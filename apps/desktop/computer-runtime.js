const {EventEmitter} = require('node:events');
const path = require('node:path');
const {isApprovalMode, reviewDesktopAccess, startDesktopTask} = require('./computer-desktop-task');
const {BrowserControl}=require('./computer-browser-control');
const {savedBrowserTask,browserFileTask,supportsBrowserFileBinding,taskID,inputID}=require('./computer-browser-task');
const validAccessRequest = value => value === undefined || (typeof value === 'string' && /^input-[a-zA-Z0-9_-]{1,122}$/.test(value));

function validateTarget(value) {
  if (value === 'demo' || value === 'offgrid-demo://research') return 'demo';
  if (typeof value !== 'string' || value.length > 2048) throw Error('target_invalid');
  let url;
  try {url=new URL(value);} catch {throw Error('target_invalid');}
  if (url.protocol !== 'https:' || url.username || url.password || require('node:net').isIP(url.hostname) || url.hostname.startsWith('[') || !url.hostname.includes('.') || /\.(localhost|local|internal|test|invalid)$/.test(url.hostname)) throw Error('target_invalid');
  return url.pathname==='/' && !url.search && !url.hash ? url.origin : url.href;
}
function validateAdditionalOrigins(value, target) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > (target ? 15 : 16) || (target === 'demo' && value.length)) throw Error('computer_browser_scope_invalid');
  const seen = new Set(target && target !== 'demo' ? [new URL(target).origin] : []);
  return value.map(origin => {
    try {
      if (typeof origin !== 'string' || Buffer.byteLength(origin,'utf8') > 512 || validateTarget(origin) !== origin) throw Error();
      const url = new URL(origin);
      if (url.origin !== origin || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(url.hostname) || seen.has(origin)) throw Error();
      seen.add(origin);
      return origin;
    } catch { throw Error('computer_browser_scope_invalid'); }
  });
}
function matchesBrowserGrant(grant,request,origins,networkMode,maxTabs) {
  return !!grant&&Date.now()<grant.expiresAt&&grant.workspace===request.workspace&&grant.approvalMode===request.approvalMode&&
    grant.networkMode===networkMode&&grant.maxTabs===maxTabs&&origins.every(site=>grant.origins.includes(site));
}
function exactBrowserDestination(saved,origin) {
  try{return !!saved?.pending_input?.url&&validateTarget(saved.pending_input.url)===origin;}
  catch{return false;}
}
// Deep links identify saved work only. They never carry prompts, service
// addresses, credentials, targets, approval policies or executable commands.
function parseComputerLink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'offgrid:' || url.hostname !== 'computer' || url.port || url.username || url.password || url.hash || !['','/'].includes(url.pathname)) return null;
    const entries = [...url.searchParams.entries()];
    if (!entries.length) return {task:null};
    if (entries.length !== 1 || entries[0][0] !== 'task' || !/^run-[a-f0-9]{32}$/.test(entries[0][1])) return null;
    return {task:entries[0][1]};
  } catch { return null; }
}
function isComputerLink(value) { return parseComputerLink(value) !== null; }

// Only child can control a task. accessChild may stay idle after the native
// worker acknowledges release of its task, retaining local document identity.
class ComputerRuntime extends EventEmitter {
  constructor({fork, root, directory, service, confirm, identity, pairing, task, principal, browserWorkspaceRoots, verify = async () => {}, verifyMenu = verify, verifyDesktopReuse = verify, stopGraceMs = 35000, stopAckMs = 5000,browserControlTimeoutMs=65000,browserMonitorMs=2000}) {
    super(); Object.assign(this,{fork,root,directory,service,confirm,identity,pairing,task,principal,browserWorkspaceRoots,verify,verifyMenu,verifyDesktopReuse,stopGraceMs,stopAckMs});
    this.verifiedDesktopWorkers = new WeakSet();
    this.state = {state:'idle'}; this.generation = 0;this.revokedChildren=new WeakSet();
    this.policyReuseOwners=new WeakSet();
    this.browserControl=new BrowserControl(this,{timeoutMs:browserControlTimeoutMs,monitorMs:browserMonitorMs});
  }
  publish(value) { this.state = value; this.emit('status',value); return value; }
  get ownsWorker() { return !!(this.child || this.accessChild); }
  async protectedBrowserWorkspaceRoots(){
    try{
      if(typeof this.browserWorkspaceRoots!=='function')return null;
      const roots=await this.browserWorkspaceRoots();
      if(!Array.isArray(roots)||roots.length>16||roots.some(root=>typeof root!=='string'||!path.isAbsolute(root)||Buffer.byteLength(root)>4096||root.includes('\0')))return null;
      return Object.freeze([...roots]);
    }catch{return null;} // Unknown ownership disables transfers, not browsing.
  }
  async desktopContext(workspace) {
    const service=this.service(),url=new URL(service);
    if(!['127.0.0.1','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('service_invalid');
    const identity=await this.identity(service);
    if(identity.product!=='offgrid'||identity.api_version!==2||identity.workspace_id!==workspace)throw Error('workspace_changed');
    if(!identity.capabilities?.includes('task-desktop-sessions-v3'))throw Error('computer_upgrade_required');
    const actor=await this.principal(service);
    if(typeof actor!=='string'||!/^[a-zA-Z0-9:_-]{1,256}$/.test(actor))throw Error('computer_scope_violation');
    return {service,workspace,actor};
  }
  // A terminal task may still be draining the last poll or closing Chromium.
  // The service revokes the old enrollment. Wait for the local release too.
  async waitForTaskRelease(request,generation,signal) {
    const child=this.child,session=this.state.target?.id;
    if(!child)return;
    const previous=this.controllerTask?.child===child?this.controllerTask:
      this.nativeContext&&request.previousSession===session?{...this.nativeContext,child,runId:request.runId}:undefined;
    if(!request.runId||!previous||previous.child!==child||previous.workspace!==request.workspace||!session||
       this.service()!==previous.service||this.revokedChildren.has(child)||['manual','taking_over','resuming'].includes(this.state.state))throw Error('session_active');
    const saved=await this.task(previous.service,previous.runId);
    if(this.generation!==generation||signal.aborted)throw Error('computer_stopped');
    const switching=saved.run_id===request.runId&&saved.status==='waiting_for_input'&&saved.pending_input?.id===request.requestId&&saved.pending_input.previous_session===session;
    if(saved.run_id!==previous.runId||(!switching&&!['completed','failed','cancelled'].includes(saved.status)))throw Error('session_active');
    if(this.child!==child)return;
    await new Promise((resolve,reject)=>{
      const cleanup=()=>{clearTimeout(timer);this.off('status',check);child.off('exit',check);signal.removeEventListener('abort',check);};
      const check=()=>{
        if(this.generation!==generation||signal.aborted){cleanup();reject(Error('computer_stopped'));}
        else if(this.child!==child){cleanup();resolve();}
      };
      const timer=setTimeout(()=>{cleanup();reject(Error('computer_handoff_unconfirmed'));},this.stopGraceMs);
      this.on('status',check);child.on('exit',check);signal.addEventListener('abort',check);check();
    });
  }
  async desktopAccessStatus() {
    const access=this.desktopAccess;
    if(!access)return {enabled:false};
    try{
      if(this.service()!==access.service)throw Error('computer_scope_violation');
      const current=await this.desktopContext(access.workspace);
      if(current.service!==access.service||current.actor!==access.actor)throw Error('computer_scope_violation');
    }catch(error){
      // A transport timeout denies this lookup. Only a confirmed identity,
      // capability or permission change revokes the owner's live session.
      if(this.desktopAccess===access&&['computer_scope_violation','service_invalid','workspace_changed','computer_upgrade_required'].includes(error.message))await this.stop();
      return {enabled:false};
    }
    return this.desktopAccess===access?{enabled:true,workspace:access.workspace}:{enabled:false};
  }
  monitorDesktopAccess() {
    clearInterval(this.accessMonitor);
    this.accessMonitor=setInterval(()=>{if(!this.accessChecking){this.accessChecking=this.desktopAccessStatus().finally(()=>{this.accessChecking=null;});}},2000);
    this.accessMonitor.unref?.();
  }
  desktopTaskEvent(child,message,correlated) {
    if(!this.desktopAccess||this.accessChild!==child||this.child!==child||this.revokedChildren.has(child))return;
    if(correlated&&(message?.runId!==this.controllerTask?.runId||message?.requestId!==this.controllerTask?.requestId))return;
    if(message?.state==='access_ready'){
      this.accessRequest=undefined;this.child=null;
      this.publish({state:'access_ready'});
    }else if(message?.state==='ready'&&message.target?.id)this.publish({state:'ready',target:message.target});
    else if(message?.state==='error')this.publish({state:'error',code:message.code});
  }
  desktopOwnerExited(child) {
    if(this.accessChild!==child)return;
    this.desktopAccess=null;this.accessChild=null;clearInterval(this.accessMonitor);
    if(this.child===child)this.child=null;
    if(!this.revokedChildren.has(child))void this.stop();
  }
  async browserSessionAccessStatus() {
    const grant=this.browserAccess;
    if(!grant)return {enabled:false};
    if(Date.now()>=grant.expiresAt){this.browserAccess=null;return {enabled:false};}
    try {
      if(await this.browserOwner(grant.service,grant.workspace)!==grant.actor)throw Error('computer_browser_scope_changed');
    } catch(error) {
      // A temporarily unreachable service cannot authorize a new browser.
      // Stop other owned work only on positive identity or permission loss.
      if(this.browserAccess===grant&&['computer_scope_violation','computer_browser_scope_changed'].includes(error.message))await this.stop();
      return {enabled:false};
    }
    if(this.browserAccess!==grant||Date.now()>=grant.expiresAt)return {enabled:false};
    const {workspace,approvalMode,networkMode,origins,maxTabs,expiresAt}=grant;
    return {enabled:true,workspace,approvalMode,networkMode,origins:[...origins],maxTabs,expiresAt};
  }
  async browserOwner(service,workspace) {
    if (this.service() !== service) throw Error('computer_browser_scope_changed');
    const identity = await this.identity(service);
    if (identity.product !== 'offgrid' || identity.api_version !== 2 || identity.workspace_id !== workspace ||
        !supportsBrowserFileBinding(identity) || !identity.capabilities.includes('browser-task-pairing-v1')) throw Error('computer_browser_scope_changed');
    const actor = await this.principal(service);
    if (this.service() !== service || typeof actor !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(actor)) throw Error('computer_browser_scope_changed');
    return actor;
  }
  // The owner may review sites before putting the keyboard down. Preparing
  // this permission makes no browser, DNS, navigation or pairing request.
  async prepareBrowserAccess(request) {
    if (this.pending || this.stopping || this.child || this.accessChild && !this.desktopAccess) throw Error('session_active');
    if (!request || Object.keys(request).some(key => !['workspace','origins','approvalMode','networkMode'].includes(key)) ||
        !Array.isArray(request.origins) || !request.origins.length || typeof request.workspace !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(request.workspace) || !['scoped_changes','full_task'].includes(request.approvalMode) ||
        !['direct','trusted-vpn'].includes(request.networkMode)) throw Error('computer_browser_scope_invalid');
    const {workspace,approvalMode,networkMode} = request;
    const scope = Object.freeze({origins:Object.freeze(validateAdditionalOrigins(request.origins)),maxTabs:8});
    const service = this.service(), url = new URL(service), generation = this.generation;
    if (!['127.0.0.1','[::1]'].includes(url.hostname) || !['http:','https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) throw Error('service_invalid');
    this.pending = true;
    try {
      const actor = await this.browserOwner(service,workspace);
      if (generation !== this.generation) throw Error('computer_stopped');
      const old = this.browserAccess;
      const sameOwner = old && old.service === service && old.workspace === workspace && old.actor === actor;
      if (old && !sameOwner) this.browserAccess = null;
      if (this.desktopAccess && (this.desktopAccess.service !== service || this.desktopAccess.workspace !== workspace || this.desktopAccess.actor !== actor)) {
        await this.stop();
        throw Error('computer_browser_scope_changed');
      }
      if (sameOwner && old.origins.length === scope.origins.length && matchesBrowserGrant(old, {workspace,approvalMode}, scope.origins, networkMode, scope.maxTabs)) {
        return this.browserSessionAccessStatus();
      }
      const decision = await this.confirm(scope.origins[0],service,networkMode,approvalMode,scope,{actor,workspace},true);
      if (decision !== 'remember') throw Error('consent_declined');
      if (actor !== await this.browserOwner(service,workspace)) throw Error('computer_browser_scope_changed');
      if (generation !== this.generation) throw Error('computer_stopped');
      this.browserAccess = Object.freeze({service,workspace,actor,approvalMode,networkMode,...scope,
        expiresAt:Date.now()+60*60*1000,usedInputs:sameOwner ? old.usedInputs : new Set()});
      this.emit('status',this.state);
      return {enabled:true,workspace,origins:[...scope.origins]};
    } finally {
      this.pending = false;
    }
  }
  async enableDesktopAccess(request) {
    if(!request||Object.keys(request).join(',')!=='workspace'||typeof request.workspace!=='string'||!request.workspace)throw Error('invalid_session');
    if(this.desktopAccess?.workspace===request.workspace){
      const current=await this.desktopAccessStatus();
      if(current.enabled&&current.workspace===request.workspace)return current;
      if(this.desktopAccess)throw Error('service_unavailable');
    }
    if(this.pending||this.ownsWorker||this.stopping)throw Error('session_active');
    return this.reviewDesktopAccess(request.workspace);
  }
  async chooseDesktopPolicy(workspace,menu,placement,showPanel) {
    if(typeof workspace!=='string'||!workspace||!menu||!(menu.mode===''||isApprovalMode(menu.mode))||
      typeof menu.locale!=='string'||menu.locale.length>32||!Number.isSafeInteger(menu.x)||!Number.isSafeInteger(menu.y))throw Error('invalid_session');
    if(this.panelReview)return {choice:'busy',enabled:false};
    if(showPanel&&!this.pending&&!this.stopping&&(!this.ownsWorker||
       this.desktopAccess?.workspace===workspace&&!this.child)){
      return this.reviewPolicyPanel(workspace,menu,showPanel);
    }
    if(!showPanel&&this.desktopAccess?.workspace===workspace){
      const current=await this.desktopAccessStatus();
      if(current.enabled&&current.workspace===workspace)return {choice:'existing',...current};
      if(this.desktopAccess)throw Error('service_unavailable');
    }
    const active=this.controllerTask;
    if(!this.pending&&!this.stopping&&active?.child===this.child&&active?.owner?.workspace===workspace&&
       this.state.state==='ready'&&this.state.target?.scope==='desktop'&&!this.revokedChildren.has(active.child)){
      const owner=await this.desktopContext(workspace);
      if(this.controllerTask===active&&this.child===active.child&&!this.stopping&&this.state.state==='ready'){
        if(owner.service!==active.owner.service||owner.actor!==active.owner.actor){await this.stop();throw Error('computer_scope_violation');}
        return {choice:'task',enabled:false,workspace,approvalMode:active.approvalMode};
      }
    }
    // The owner can still inspect/change the policy while another controller
    // holds native input. Never stop that controller just to open a menu.
    if(this.pending||this.ownsWorker||this.stopping)return {choice:'busy',enabled:false};
    const effective=menu.mode==='full_task'?{...menu,mode:''}:menu;
    return this.reviewDesktopAccess(workspace,effective,placement);
  }
  async reviewPolicyPanel(workspace,menu,showPanel) {
    const generation=this.generation, review=new AbortController();
    this.panelReview=review;
    try {
      const context=await this.desktopContext(workspace);
      const retained=this.desktopAccess;
      if(retained&&(retained.actor!==context.actor||retained.workspace!==workspace||retained.service!==context.service)){
        await this.stop(); throw Error('computer_scope_violation');
      }
      if(review.signal.aborted||generation!==this.generation)throw Error('computer_stopped');
      const selected=menu.mode==='full_task'&&!retained?'':menu.mode;
      const choice=await showPanel(selected,review.signal);
      if(review.signal.aborted||generation!==this.generation)throw Error('computer_stopped');
      if(choice==='dismissed'||choice==='settings')return {choice,enabled:!!retained,workspace};
      if(!isApprovalMode(choice))throw Error('invalid_session');
      const now=await this.desktopContext(workspace);
      if(review.signal.aborted||generation!==this.generation||now.service!==context.service||now.actor!==context.actor||
        this.desktopAccess!==retained||this.pending||this.stopping||this.child)throw Error('computer_scope_violation');
      if(choice!=='full_task'){
        if(retained&&(await this.stop()).state!=='stopped')throw Error('computer_stop_unconfirmed');
        return {choice,enabled:false};
      }
      if(retained)return {choice,enabled:true,workspace,reused:true};
      return await this.reviewDesktopAccess(workspace,menu,undefined,context);
    } finally {
      if(this.panelReview===review)this.panelReview=null;
    }
  }
  reviewDesktopAccess(workspace,menu,placement,reviewedContext) {
    return reviewDesktopAccess(this, workspace, menu, placement, reviewedContext);
  }
  startDesktop(request) {
    return startDesktopTask(this, request);
  }
  async discoverNative(request) {
    if(!request || Object.keys(request).some(k=>!['workspace','requestId'].includes(k)) || typeof request.workspace!=='string' || !request.workspace || !validAccessRequest(request.requestId)) throw Error('invalid_session');
    const refresh = request.requestId && this.child && !this.accessChild && this.state.state === 'selecting' &&
      this.nativeContext?.workspace === request.workspace && this.accessRequest === request.requestId;
    if(this.pending || this.ownsWorker && !refresh || this.stopping) throw Error('session_active');
    if(refresh && this.nativeContext.refreshTargets!==1)throw Error('computer_upgrade_required');
    this.accessRequest=request.requestId;
    this.pending=true;const generation=refresh ? this.generation : ++this.generation;
    try {
      const service=this.service(),url=new URL(service);
      if(!['127.0.0.1','[::1]'].includes(url.hostname) || !['http:','https:'].includes(url.protocol) || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw Error('service_invalid');
      const identity=await this.identity(service);
      if(generation!==this.generation)return this.state;
      if(identity.product!=='offgrid' || identity.api_version!==2 || identity.workspace_id!==request.workspace) throw Error('workspace_changed');
      if(!identity.capabilities?.includes('native-computer-sessions-v2'))throw Error('computer_upgrade_required');
      // Check the signed-in service administrator before exposing local target
      // titles. This unused short-lived code is replaced after target selection.
      await this.pairing(service);
      if(generation!==this.generation)return this.state;
      if(refresh) {
        if(this.nativeContext?.service!==service || !this.child)throw Error('workspace_changed');
        this.publish({state:'starting'});
        this.child.postMessage({type:'refresh-targets'});
        return await this.waitNativeState('selecting',generation);
      }
      await this.verify(this.root);
      if(generation!==this.generation)return this.state;
      const env={...process.env};delete env.NODE_OPTIONS;delete env.NODE_PATH;delete env.ELECTRON_RUN_AS_NODE;
      const child=this.fork(path.join(this.root,'native-managed.cjs'),[],{stdio:'ignore',serviceName:'OffGrid application assistant',env});
      this.child=child;this.nativeContext={service,workspace:request.workspace,generation};
      child.on('message',message=>{
        if(this.child!==child || generation!==this.generation)return;
        if(message?.state==='booted'){
          this.nativeContext.refreshTargets=message.refreshTargets;
          child.postMessage({type:'discover',service,workspace:request.workspace,directory:this.directory});
        }
        if(message?.state==='selecting' && Array.isArray(message.targets))this.publish({state:'selecting',targets:message.targets});
        if(message?.state==='ready' && message.target?.id)this.publish({state:'ready',target:message.target});
        if(message?.state==='error')this.publish({state:'error',code:message.code});
        if(message?.state==='stopped')this.publish({state:'stopped'});
      });
      child.once('exit',()=>{if(this.child===child){this.child=null;this.nativeContext=null;if(this.state.state!=='error')this.publish({state:'stopped'});}});
      this.publish({state:'starting'});
      return await this.waitNativeState('selecting',generation);
    } catch(error) {if(generation===this.generation)this.publish({state:'error',code:error.message});throw error;}
    finally {this.pending=false;}
  }
  waitNativeState(expected,generation,timeout=60000) {
    return new Promise((resolve,reject)=>{
      const check=()=>{
        if(generation!==this.generation || this.state.state==='stopped')return finish(Error('computer_stopped'));
        if(this.state.state==='error')return finish(Error(this.state.code || 'computer_worker_unavailable'));
        if(Array.isArray(expected)?expected.includes(this.state.state):this.state.state===expected)return finish();
      };
      const finish=error=>{clearTimeout(timer);this.removeListener('status',check);error?reject(error):resolve(this.state);};
      const timer=setTimeout(()=>{void this.stop();finish(Error('computer_worker_timeout'));},timeout);
      this.on('status',check);check();
    });
  }
  async startNative(request) {
    if(this.pending || this.stopping || !this.child || !this.nativeContext || this.state.state!=='selecting') throw Error('computer_session_unavailable');
    request={...request,approvalMode:request?.approvalMode??'scoped_changes'};
    if(!request || Object.keys(request).some(k=>!['workspace','target','approvalMode','requestId'].includes(k)) || request.requestId!==this.accessRequest || request.workspace!==this.nativeContext.workspace || typeof request.target!=='string' || !this.state.targets.some(t=>t.id===request.target) || !isApprovalMode(request.approvalMode)) throw Error('computer_stale_target');
    this.pending=true;const {service,workspace,generation}=this.nativeContext;
    try {
      const identity=await this.identity(service);
      if(generation!==this.generation)return this.state;
      if(identity.product!=='offgrid' || identity.workspace_id!==workspace || identity.api_version!==2)throw Error('workspace_changed');
      if(!identity.capabilities?.includes('native-computer-sessions-v2'))throw Error('computer_upgrade_required');
      const {code}=await this.pairing(service);
      if(generation!==this.generation)return this.state;
      if(!/^[a-f0-9]{64}$/.test(code))throw Error('pairing_failed');
      this.publish({state:'starting'});
      this.child.postMessage({type:'start-native',target:request.target,code,approvalMode:request.approvalMode});
      return await this.waitNativeState('ready',generation);
    } finally {this.pending=false;}
  }
  async start(request) {
    if (this.pending || this.accessChild&&!this.desktopAccess || this.stopping) throw Error('session_active');
    request={...request,approvalMode:request?.approvalMode??'scoped_changes'};
    if (!request || Object.keys(request).some(k=>!['origin','additionalOrigins','workspace','networkMode','upload','approvalMode','requestId','runId','previousSession','reuseOnly'].includes(k)) || typeof request.workspace !== 'string' || !request.workspace || !isApprovalMode(request.approvalMode) || !validAccessRequest(request.requestId) || request.runId!==undefined&&(!taskID(request.runId)||!inputID(request.requestId)) || request.previousSession!==undefined&&(!request.runId||typeof request.previousSession!=='string'||!/^[-a-zA-Z0-9_]{1,128}$/.test(request.previousSession)) || request.reuseOnly!==undefined&&(request.reuseOnly!==true||!request.runId||request.upload)) throw Error('invalid_session');
    if (request.upload && (Object.keys(request.upload).sort().join(',')!=='id,name,path,sha256,size' || typeof request.upload.path!=='string' || !path.isAbsolute(request.upload.path) || typeof request.upload.name!=='string' || request.upload.name.length>255 || !Number.isSafeInteger(request.upload.size) || request.upload.size<0 || request.upload.size>512*1024*1024 || typeof request.upload.id!=='string' || !/^[a-f0-9]{32}$/.test(request.upload.id) || typeof request.upload.sha256!=='string' || !/^[a-f0-9]{64}$/.test(request.upload.sha256))) throw Error('computer_upload_invalid');
    const origin = validateTarget(request.origin);
    const additionalOrigins = Object.freeze(validateAdditionalOrigins(request.additionalOrigins, origin));
    // Snapshot nested IPC values before consent; caller mutation cannot change
    // the exact destinations or selected file that the user approved.
    request = {...request, additionalOrigins, ...(request.upload ? {upload:Object.freeze({...request.upload})} : {})};
    const networkMode = request.networkMode ?? 'direct';
    if (!['direct','trusted-vpn'].includes(networkMode) || (origin === 'demo' && networkMode !== 'direct')) throw Error('network_mode_invalid');
    const origins=Object.freeze(origin==='demo'?['demo']:[new URL(origin).origin,...additionalOrigins]);
    this.pending=true;let generation;
    let startupFailure;
    try {
      const previous=this.generation;
      if(request.reuseOnly){
        const grant=this.browserAccess;
        // Merely checking a previously approved site cannot displace a running
        // editor. Validate owner, site scope and saved input before a handoff.
        if(!matchesBrowserGrant(grant,request,origins,networkMode,8)){
          if(grant&&(grant.approvalMode!==request.approvalMode||Date.now()>=grant.expiresAt))this.browserAccess=null;
          throw Error('computer_browser_consent_required');
        }
        const status=await this.browserSessionAccessStatus();
        if(previous!==this.generation)throw Error('computer_stopped');
        if(!status.enabled||this.browserAccess!==grant)throw Error('computer_browser_consent_required');
        const saved=await this.task(grant.service,request.runId);
        savedBrowserTask(saved,{runId:request.runId,inputId:request.requestId,previousSession:request.previousSession,checkDestination:true,approvalMode:request.approvalMode,origin});
        if(!exactBrowserDestination(saved,origin)||saved.requested_computer_approval_mode!==request.approvalMode)throw Error('computer_browser_consent_required');
        if(grant.usedInputs.has(`${request.runId}:${request.requestId}`))throw Error('computer_handoff_unconfirmed');
        if(previous!==this.generation||this.browserAccess!==grant)throw Error('computer_stopped');
      }
      if(this.child){
        this.transition={id:request.requestId,cancel:new AbortController()};
        await this.waitForTaskRelease(request,previous,this.transition.cancel.signal);
      }
      if(this.generation!==previous||this.transition?.cancel.signal.aborted)throw Error('computer_stopped');
      this.transition=undefined;
      this.accessRequest=request.requestId;generation=++this.generation;
      const service = this.service();
      const url = new URL(service);
      if (!['127.0.0.1','[::1]'].includes(url.hostname) || !['http:','https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('service_invalid');
      const identity = await this.identity(service);
      if (generation !== this.generation) return this.state;
      if (identity.product !== 'offgrid' || identity.api_version !== 2 || identity.workspace_id !== request.workspace) throw Error('workspace_changed');
      const workspaceEnabled = Array.isArray(identity.capabilities) && identity.capabilities.includes('browser-workspace-v1');
      if (additionalOrigins.length && !workspaceEnabled) throw Error('computer_browser_workspace_unsupported');
      const actor = this.principal ? await this.principal(service) : undefined;
      if (generation !== this.generation) return this.state;
      if(this.desktopAccess&&(this.desktopAccess.service!==service||this.desktopAccess.workspace!==request.workspace||this.desktopAccess.actor!==actor)){
        await this.stop();throw Error('computer_browser_scope_changed');
      }
      const fileTask=request.runId&&supportsBrowserFileBinding(identity)?browserFileTask({actor,workspace:request.workspace,runId:request.runId,inputId:request.requestId}):undefined;
      if(request.previousSession&&(!fileTask||!identity.capabilities?.includes('browser-task-pairing-v1')))throw Error('computer_upgrade_required');
      const checkTask=async()=>{
        if(!request.runId)return;
        const saved=await this.task(service,request.runId);
        if(generation!==this.generation)throw Error('computer_stopped');
        savedBrowserTask(saved,{runId:request.runId,inputId:request.requestId,previousSession:request.previousSession,checkDestination:true,approvalMode:request.approvalMode,origin});
        return saved;
      };
      const checkFileContext=async()=>{
        if(!fileTask)return;
        const current=await this.identity(service),currentActor=await this.principal(service);
        if(generation!==this.generation)throw Error('computer_stopped');
        if(this.service()!==service||current.product!=='offgrid'||current.api_version!==2||current.workspace_id!==request.workspace||currentActor!==actor)throw Error('computer_browser_scope_changed');
        if(!supportsBrowserFileBinding(current))throw Error('computer_upgrade_required');
        const currentTask=await checkTask();
        if((reused||consent==='remember')&&(!current.capabilities?.includes('browser-task-pairing-v1')||
           currentTask.requested_computer_approval_mode!==request.approvalMode||!exactBrowserDestination(currentTask,origin)))throw Error('computer_browser_scope_changed');
        if(reused&&(this.browserAccess!==grant||Date.now()>=grant.expiresAt))throw Error('computer_browser_consent_required');
      };
      const saved=await checkTask();
      const scope = Object.freeze({origins,maxTabs:workspaceEnabled?8:1});
      const canRemember=!!fileTask&&origin!=='demo'&&!request.upload&&request.approvalMode!=='ask_every_time'&&
        identity.capabilities.includes('browser-task-pairing-v1')&&saved.requested_computer_approval_mode===request.approvalMode&&
        exactBrowserDestination(saved,origin);
      const grant=this.browserAccess;
      if(grant&&(grant.service!==service||grant.workspace!==request.workspace||grant.actor!==actor||
         grant.approvalMode!==request.approvalMode||Date.now()>=grant.expiresAt))this.browserAccess=null;
      const reused=canRemember&&this.browserAccess===grant&&matchesBrowserGrant(grant,request,scope.origins,networkMode,scope.maxTabs);
      const accessKey=`${request.runId}:${request.requestId}`;
      if(reused&&grant.usedInputs.has(accessKey))throw Error('computer_handoff_unconfirmed');
      if(!reused&&request.reuseOnly)throw Error('computer_browser_consent_required');
      let consent=true;
      if(!reused){
        this.publish({state:'consent'});
        consent=await this.confirm(origin,service,networkMode,request.approvalMode,scope,...(canRemember?[{workspace:request.workspace,actor}]:[]));
      }
      if (generation !== this.generation) return this.state;
      if (consent!==true&&consent!=='remember') return this.publish({state:'idle',code:'consent_declined'});
      const currentIdentity = await this.identity(service);
      if (generation !== this.generation) return this.state;
      if (this.service() !== service || currentIdentity.product !== 'offgrid' || currentIdentity.api_version !== 2 || currentIdentity.workspace_id !== request.workspace || workspaceEnabled !== (Array.isArray(currentIdentity.capabilities) && currentIdentity.capabilities.includes('browser-workspace-v1')) || this.principal && await this.principal(service) !== actor) throw Error('computer_browser_scope_changed');
      if(fileTask&&!supportsBrowserFileBinding(currentIdentity))throw Error('computer_upgrade_required');
      if (generation !== this.generation) return this.state;
      const rechecked=await checkTask();
      if((reused||consent==='remember')&&(!canRemember||rechecked.requested_computer_approval_mode!==request.approvalMode||
         !exactBrowserDestination(rechecked,origin)||!currentIdentity.capabilities?.includes('browser-task-pairing-v1')))throw Error('computer_browser_scope_changed');
      this.publish({state:'starting'});
      await this.verify(this.root);
      if (generation !== this.generation) return this.state;
      await checkFileContext();
      // Enroll only after consent and integrity checks, so time spent reading
      // the native prompt cannot expire a code or create an unused enrollment.
      const {code}=await this.pairing(service,...(fileTask?[{protocol_version:1,run_id:request.runId,input_id:request.requestId,previous_session:request.previousSession??'',approval_mode:request.approvalMode}]:[]));
      if (generation !== this.generation) return this.state;
      if (!/^[a-f0-9]{64}$/.test(code)) throw Error('pairing_failed');
      await checkFileContext();
      const browserWorkspaceRoots=fileTask?await this.protectedBrowserWorkspaceRoots():null;
      if(generation!==this.generation)return this.state;
      if(reused&&(this.browserAccess!==grant||Date.now()>=grant.expiresAt))throw Error('computer_browser_consent_required');
      const env = {...process.env, PLAYWRIGHT_BROWSERS_PATH:path.join(this.root,'browsers')};
      delete env.NODE_OPTIONS; delete env.NODE_PATH; delete env.ELECTRON_RUN_AS_NODE;
      if(reused)grant.usedInputs.add(accessKey);
      const child = this.fork(path.join(this.root,'managed.cjs'),[],{stdio:'ignore',serviceName:'OffGrid browser assistant',env});
      this.child = child;
      this.controllerTask=request.runId?{child,service,workspace:request.workspace,runId:request.runId}:undefined;
      this.browserControl.bind({child,generation,service,workspace:request.workspace,actor,origin,networkMode,approvalMode:request.approvalMode,scope,additionalOrigins,workspaceEnabled,fileTask,taskPairing:identity.capabilities?.includes('browser-task-pairing-v1')===true});
      return await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(Error(error)) : resolve(this.state); };
        const timer = setTimeout(()=>{ void this.stop(); finish('startup_timeout'); },60000);
        child.on('message', message => {
          if (this.child !== child || generation !== this.generation) return;
          if(this.browserControl.initial(message))return;
        if (message?.state === 'booted') {
          if(fileTask&&message.browserFileBindingProtocol!==1){startupFailure='computer_upgrade_required';finish(startupFailure);void this.stop();return;}
          child.postMessage({type:'start',service,origin,...(additionalOrigins.length?{additionalOrigins}:{}),expectedBrowserWorkspace:workspaceEnabled,...(fileTask?{fileTask}:{}),networkMode,code,workspace:request.workspace,directory:this.directory,browserWorkspaceRoots,upload:request.upload,approvalMode:request.approvalMode});
        }
          else if (message?.state === 'ready' && message.target?.id) {
            if(consent==='remember'&&canRemember)this.browserAccess=Object.freeze({service,workspace:request.workspace,actor,approvalMode:request.approvalMode,networkMode,origins:scope.origins,maxTabs:scope.maxTabs,expiresAt:Date.now()+60*60*1000,usedInputs:new Set([accessKey])});
            this.publish({state:'ready',target:{id:message.target.id,origin:message.target.origin}}); finish();
          }
          else if (message?.state === 'error') { this.publish({state:'error',code:message.code,...(this.state.target?{target:this.state.target}:{})}); finish(message.code); }
          else if (message?.state === 'stopped') this.publish({state:'stopped'});
        });
        child.once('exit', code => {
          if (this.child === child) {
            if(code!==0)this.browserAccess=null;
            this.browserControl.invalidate();this.child=null;this.accessRequest=undefined;
            if(this.state.state!=='error'&&!this.stopping)this.publish({state:this.desktopAccess?'access_ready':'stopped'});
          }
          finish('companion_stopped');
        });
      });
    } catch (error) {
      if(generation===undefined)throw error;
      if(generation!==this.generation&&!startupFailure)return this.state;
      if(error.message==='computer_browser_consent_required'){
        this.accessRequest=undefined;
        this.publish({state:this.desktopAccess?'access_ready':'idle'});
      } else {
        this.publish({state:'error',code:startupFailure??error.message});
      }
      throw Error(startupFailure??error.message);
    }
    finally { this.pending=false;this.transition=undefined; }
  }
  // Check and revoke in the same main-process turn. Renderer status checks alone
  // race with a different task acquiring the controller. No match is a no-op.
  stopAccess(request) {
    if (!request || Object.keys(request).length!==1) throw Error('invalid_session');
    if (Object.hasOwn(request,'requestId')) {
      if (!request.requestId || !validAccessRequest(request.requestId)) throw Error('invalid_session');
      if (request.requestId!==this.accessRequest) {
        if(this.transition?.id!==request.requestId)return Promise.resolve({state:'not_owned'});
        // The new input has not acquired the old task's controller.
        this.transition.cancel.abort();
        return Promise.resolve({state:'stopped'});
      }
    } else if (Object.hasOwn(request,'session')) {
      if (typeof request.session!=='string' || !request.session || request.session.length>128) throw Error('invalid_session');
      if (request.session!==this.state.target?.id) return Promise.resolve({state:'not_owned'});
    } else throw Error('invalid_session');
    return this.stop();
  }
  stop() {
    if (this.stopping) return this.stopping;
    this.stopping = this.stopOwned().finally(() => { this.stopping = null; });
    return this.stopping;
  }
  stopWorker(child) {
    return new Promise(resolve=>{
      let timer,acknowledgement,settled=false;
      const finish=ok=>{
        if(settled)return;
        settled=true;clearTimeout(timer);clearTimeout(acknowledgement);
        child.removeListener('exit',exited);resolve(ok);
      };
      const exited=()=>finish(true);
      const force=()=>{
        acknowledgement=setTimeout(()=>finish(false),this.stopAckMs);
        try{if(child.kill()===false)finish(false);}catch{finish(false);}
      };
      child.once('exit',exited);
      timer=setTimeout(force,this.stopGraceMs);
      try{child.postMessage({type:'stop'});}catch{clearTimeout(timer);force();}
    });
  }
  async stopOwned() {
    const target=this.state.target;
    ++this.generation;
    this.panelReview?.abort();
    this.transition?.cancel.abort();
    this.browserControl.invalidate();
    this.desktopAccess=null;this.browserAccess=null;clearInterval(this.accessMonitor);
    const owned=new Set([this.child,this.accessChild].filter(Boolean));
    for(const child of owned)this.revokedChildren.add(child);
    const stopped=await Promise.all([...owned].map(child=>
      this.stopWorker(child).then(acknowledged=>{
        if(acknowledged&&this.child===child)this.child=null;
        if(acknowledged&&this.accessChild===child)this.accessChild=null;
        return acknowledged;
      })
    ));
    // Retain unacknowledged handles and block new grants until Stop succeeds.
    if(stopped.includes(false))return this.publish({state:'error',code:'stop_unconfirmed',...(target?{target}:{})});
    this.child=null;this.accessRequest=undefined;
    return this.publish({state:'stopped'});
  }
}
module.exports = {ComputerRuntime, validateTarget, validateAdditionalOrigins, isComputerLink, parseComputerLink};
