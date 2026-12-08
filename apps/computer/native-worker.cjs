// Private host integration, not a renderer API or network listener. A worker
// accepts consent from the local device owner. Its journal binds each action.
const {spawn} = require('node:child_process');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {verifyNativePack} = require('./pack.cjs');
const {EventEmitter} = require('node:events');
const {nativeFeatures} = require('./native-features.cjs');
const MAX_FRAME = 1024 * 1024;

function frame(value) {
  const body = Buffer.from(JSON.stringify(value));
  if (!body.length || body.length > MAX_FRAME) throw Error('computer_invalid_action');
  const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}

class NativeWorker extends EventEmitter {
  constructor({root, directory, protocol = 2, platform = process.platform, arch = process.arch, verify = verifyNativePack, spawnWorker = spawn, timeoutMs = 30000, approvalMs = 300000, stopMs = 3000}) {
    super(); Object.assign(this, {root, directory, protocol, platform, arch, verify, spawnWorker, timeoutMs, approvalMs, stopMs});
    this.generation = 0; this.buffer = Buffer.alloc(0); this.revoked = true;
  }
  async start(panelReceipt) {
    if (this.child || this.starting || this.stopping) throw Error('computer_input_in_use');
    this.starting = true; const generation = ++this.generation;
    try {
      if (![2,3].includes(this.protocol)) throw Error('computer_protocol_invalid');
      if (!{win32:['x64'],darwin:['x64','arm64'],linux:['x64']}[this.platform]?.includes(this.arch)) throw Error('computer_driver_unavailable');
      const profile=await this.verify(this.root, this.platform, this.arch);
      this.contracts=nativeFeatures(profile?.contracts);
      this.features={};
      if (generation !== this.generation) throw Error('computer_stopped');
      const env = {...process.env};
      delete env.NODE_OPTIONS; delete env.NODE_PATH; delete env.ELECTRON_RUN_AS_NODE;
      delete env.OFFGRID_DESKTOP_POLICY_RECEIPT;
      delete env.OFFGRID_DESKTOP_POLICY_BINDING;
      if(panelReceipt){
        if(this.platform!=='win32'||this.arch!=='x64'||this.protocol!==3)throw Error('computer_protocol_invalid');
        env.OFFGRID_DESKTOP_POLICY_RECEIPT=panelReceipt.token;
        env.OFFGRID_DESKTOP_POLICY_BINDING=panelReceipt.binding;
      }
      this.desktopPanelReceipt=undefined;
      const executable = this.platform === 'win32' ? 'offgrid-computer.exe' : 'offgrid-computer';
      const child = this.spawnWorker(path.join(this.root, 'native', executable), ['--state', path.resolve(this.directory), ...(this.protocol===3?['--protocol','3']:[]), ...(this.platform==='win32'?['--stop-control','app']:[])], {windowsHide:true, shell:false, stdio:['pipe','pipe','pipe'], env});
      this.child = child;
      this.revoked = false;
      this.booted = false;
      // Never forward provider stderr: it is diagnostics, not an instruction or
      // a reason to include application content in the service's event log.
      child.stderr?.resume();
      child.stdin.on('error', () => this.fail('computer_worker_unavailable'));
      child.stdout.on('data', data => this.receive(child, data));
      child.on('error', () => this.fail('computer_worker_unavailable'));
      child.once('exit', () => {
        if (this.child !== child) return;
        this.child = null; this.buffer = Buffer.alloc(0);
        this.rejectStartup('computer_worker_stopped');
        this.rejectPending(this.pending?.kind === 'execute' ? 'computer_uncertain_outcome' : 'computer_worker_stopped');
        this.emit('stopped');
      });
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>this.fail('computer_worker_timeout'),10000);
        this.startup={resolve,reject,timer};
      });
      return this;
    } finally { this.starting = false; }
  }
  request(kind, args = {}) {
    if (!this.child || this.stopping || this.revoked) return Promise.reject(Error('computer_worker_stopped'));
    if (!this.booted) return Promise.reject(Error('computer_worker_starting'));
    if (this.pending) return Promise.reject(Error('computer_busy'));
    if (!args || typeof args !== 'object' || Array.isArray(args)) return Promise.reject(Error('computer_invalid_action'));
    const documentOperation = args.operation?.kind === 'document' || Array.isArray(args.step?.actions) && args.step.actions.some(action => action?.operation?.kind === 'document');
    if (documentOperation && this.features.native_documents !== 1) return Promise.reject(Error('computer_document_unavailable'));
    const fields = {targets:[],select:['target','binding','approval_mode'],observe:[],prepare:['operation','observation'],verify:['operation','observation'],approve:['step','automatic'],execute:['step','grant'],...(this.features.native_documents===1?{documents:[],read_document:['observation',...(Object.hasOwn(args,'page')?['page']:[])]} : {}),...(this.protocol===3?{enable_desktop:['permission'],release_desktop:[],desktop_identity:[],grant_desktop:['desktop','approval_mode','prompt',...(Object.hasOwn(args,'service')?['service']:[])],applications:[],surfaces:[],prepare_lifecycle:['operation'],verify_application:['application']}:{})}[kind];
    if(kind==='grant_desktop'&&args.permission&&this.desktopTaskReview===1&&!Object.hasOwn(args,'service'))fields.push('permission');
    if(kind==='grant_desktop'&&args.session_bound===true&&this.protocol===3&&(Object.hasOwn(args,'service')||fields.includes('permission')))fields.push('session_bound');
    const allowed=kind==='accept_desktop_policy'&&this.desktopPanelReceipt===1?['permission','receipt']:
      kind==='choose_desktop_policy'&&this.protocol===3?['permission','menu']:
      kind==='reopen_saved_document'&&this.protocol===3&&this.features.saved_document_reopen===1?['saved']:fields;
    if (!allowed || !args || Object.keys(args).length !== allowed.length || allowed.some(field => !Object.hasOwn(args,field))) return Promise.reject(Error('computer_invalid_action'));
    const id = randomUUID();
    let encoded;
    try { encoded = frame({protocol:this.protocol,id,kind,...args}); } catch { return Promise.reject(Error('computer_invalid_action')); }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.fail(kind === 'execute' ? 'computer_uncertain_outcome' : 'computer_worker_timeout'); }, ['select','approve','grant_desktop','enable_desktop','choose_desktop_policy'].includes(kind) ? this.approvalMs : this.timeoutMs);
      this.pending = {id,kind,resolve,reject,timer};
      try { this.child.stdin.write(encoded); } catch { this.fail('computer_worker_unavailable'); }
    });
  }
  receive(child, data) {
    if (child !== this.child || this.stopping) return;
    if (data.length + this.buffer.length > MAX_FRAME + 4) { this.fail('computer_protocol_invalid'); return; }
    this.buffer = Buffer.concat([this.buffer,data]);
    if (this.buffer.length < 4) return;
    const length = this.buffer.readUInt32BE();
    if (!length || length > MAX_FRAME) { this.fail('computer_protocol_invalid'); return; }
    if (this.buffer.length < 4 + length) return;
    // One request is in flight; extra responses or unsolicited events cannot
    // be silently treated as the next approved call's acknowledgement.
    if (this.buffer.length !== 4 + length) { this.fail('computer_protocol_invalid'); return; }
    let value;
    try { value = JSON.parse(this.buffer.subarray(4).toString('utf8')); } catch { this.fail('computer_protocol_invalid'); return; }
    this.buffer = Buffer.alloc(0);
    if (!this.booted) {
      if (!value || value.protocol!==this.protocol || value.id!=='startup' || !this.startup || Object.keys(value).some(k=>!['protocol','id','result','error'].includes(k))) {this.fail('computer_protocol_invalid');return;}
      if(value.error){this.fail(/^computer_[a-z_]+$/.test(value.error)?value.error:'computer_provider_unavailable');return;}
      if(value.result?.ready!==true){this.fail('computer_protocol_invalid');return;}
      try {
        if(Object.keys(value.result).some(key=>!['ready','native_features','desktop_task_review','desktop_panel_receipt'].includes(key)))throw Error('computer_protocol_invalid');
        if(value.result.desktop_panel_receipt!==undefined){
          if(this.protocol!==3||this.platform!=='win32'||this.arch!=='x64'||value.result.desktop_panel_receipt!==1)throw Error('computer_protocol_invalid');
          this.desktopPanelReceipt=1;
        }
        if(value.result.desktop_task_review!==undefined){
          if(this.protocol!==3||value.result.desktop_task_review!==1)throw Error('computer_protocol_invalid');
          this.desktopTaskReview=1;
        }
        const advertised=nativeFeatures(value.result.native_features);
        if(advertised.native_documents && this.contracts.native_documents!==advertised.native_documents)throw Error('computer_protocol_invalid');
        if(advertised.saved_document_reopen && this.contracts.saved_document_reopen!==1)throw Error('computer_protocol_invalid');
        this.features=advertised;
      }catch {this.fail('computer_protocol_invalid');return;}
      const startup=this.startup;this.startup=null;clearTimeout(startup.timer);this.booted=true;startup.resolve();return;
    }
    if (!value || value.protocol !== this.protocol || value.id !== this.pending?.id || Object.keys(value).some(k=>!['protocol','id','result','error'].includes(k))) { this.fail('computer_protocol_invalid'); return; }
    const pending = this.pending; this.pending = null; clearTimeout(pending.timer);
    if (value.error) {
      const code = typeof value.error === 'string' && /^computer_[a-z_]+$/.test(value.error) ? value.error : 'computer_provider_unavailable';
      pending.reject(Object.assign(Error(code),{result:value.result}));
    } else {
      if (pending.kind === 'targets') this.targets = structuredClone(value.result);
      pending.resolve(value.result);
    }
  }
  rejectPending(code) {
    if (!this.pending) return;
    const pending=this.pending; this.pending=null; clearTimeout(pending.timer);
    pending.reject(Error(pending.kind==='execute' ? 'computer_uncertain_outcome' : code));
  }
  rejectStartup(code){if(!this.startup)return;const startup=this.startup;this.startup=null;clearTimeout(startup.timer);startup.reject(Error(code));}
  fail(code) { this.rejectStartup(code); this.rejectPending(code); void this.stop().catch(()=>{}); }
  stop() {
    this.revoked = true;
    this.rejectStartup('computer_stopped');
    if (this.stopping) return this.stopping;
    ++this.generation;
    this.stopping=this.stopOwned().finally(()=>{this.stopping=null;});
    return this.stopping;
  }
  async stopOwned() {
    const child=this.child;
    this.rejectPending('computer_stopped');
    if (!child) return;
    await new Promise((resolve,reject)=>{
      let timeout,settled=false;
      const finish=err=>{if(settled)return;settled=true;clearTimeout(timeout);child.removeListener('exit',exited);err?reject(Error(err)):resolve();};
      const exited=()=>finish();
      child.once('exit',exited);
      const force=()=>{
        timeout=setTimeout(()=>finish('computer_stop_unconfirmed'),this.stopMs);
        try {if(child.kill()===false)finish('computer_stop_unconfirmed');} catch {finish('computer_stop_unconfirmed');}
      };
      timeout=setTimeout(force,this.stopMs);
      try {child.stdin.write(frame({protocol:this.protocol,id:randomUUID(),kind:'stop'}));} catch {clearTimeout(timeout);force();}
    });
    // Do not clear ownership on a timer or on a response. Only process exit
    // proves this worker cannot dispatch another provider call.
  }
}
module.exports={NativeWorker,frame};
