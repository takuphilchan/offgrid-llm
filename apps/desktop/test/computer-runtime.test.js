const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {ComputerRuntime,isComputerLink,parseComputerLink,validateTarget,validateAdditionalOrigins}=require('../computer-runtime');
const copy=require('../../web/src/i18n/computer-experience.json');
const fs=require('node:fs');
const path=require('node:path');
const code='a'.repeat(64);
const request={origin:'demo',workspace:'owned-workspace'};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const desktopRun='run-'+'d'.repeat(32);
const desktopRequest={workspace:'owned-workspace',runId:desktopRun,requestId:'input-desktop'};
const desktopIdentity=async()=>({product:'offgrid',api_version:2,workspace_id:'owned-workspace',capabilities:['task-desktop-sessions-v3']});
const desktopTask=async()=>({run_id:desktopRun,status:'waiting_for_input',pending_input:{id:'input-desktop',mode:'desktop'},prompt:'Open Chrome',requested_computer_scope:'desktop',requested_computer_approval_mode:'full_task'});
function fixture(overrides={}) {
 const child=new EventEmitter(); const messages=[]; const forks=[]; let confirmations=0;
 child.postMessage=m=>{messages.push(m);if(m.type==='stop') queueMicrotask(()=>child.emit('exit',0));};
 child.kill=()=>child.emit('exit',1);
 const runtime=new ComputerRuntime({root:'test-pack',directory:'test-profile',service:()=> 'http://127.0.0.1:11611',
   identity:async()=>({product:'offgrid',api_version:2,workspace_id:'owned-workspace',capabilities:['native-computer-sessions-v2']}),
   pairing:async()=>({code}),
   confirm:async()=>{confirmations++;return true;},
   fork:(...args)=>{forks.push(args);queueMicrotask(()=>child.emit('message',{state:'booted',desktopPolicyMenu:1,desktopTaskReview:1}));return child;},...overrides});
 return {runtime,child,messages,forks,confirmations:()=>confirmations};
}

test('task desktop consent uses saved task policy, no picker and exact v3 enrollment',async()=>{
 const pair=[];const f=fixture({identity:desktopIdentity,task:desktopTask,verify:async()=>{},pairing:async(_service,body)=>{pair.push(body);return {code};}});
 const pending=f.runtime.startDesktop(desktopRequest);await tick();
 assert.equal(f.forks.length,1);assert.equal(f.messages[0].type,'start-desktop');
 assert.equal(f.messages[0].prompt,'Open Chrome');assert.equal(f.messages[0].approvalMode,'full_task');
 assert.deepEqual(pair,[{protocol_version:3,run_id:desktopRun,input_id:'input-desktop'}]);
 assert.equal(f.messages.some(m=>m.type==='discover'||m.type==='start-native'),false);
 f.child.emit('message',{state:'ready',target:{id:'session',scope:'desktop'}});
 assert.equal((await pending).target.scope,'desktop');await f.runtime.stop();
});

async function fullAccessFixture(overrides={}){
 const f=fixture({identity:desktopIdentity,principal:async()=> 'local-admin',task:desktopTask,...overrides});
 const enabling=f.runtime.enableDesktopAccess({workspace:'owned-workspace'});await tick();
 assert.equal(f.messages[0].type,'enable-desktop');
 assert.equal(f.runtime.desktopAccess,undefined,'spawn does not mean consent');
 f.child.emit('message',{state:'access_ready',desktopPolicyReuse:1});await enabling;
 return f;
}
test('explicit session consent reuses one owned host across tasks without another enable',async()=>{
 const checks=[];
 const f=await fullAccessFixture({verify:async()=>checks.push('full'),verifyDesktopReuse:async()=>checks.push('native')});
 checks.length=0;
 try{
  for(let i=0;i<2;i++){
   const pending=f.runtime.startDesktop({...desktopRequest,reuseOnly:true});await tick();
   assert.equal(f.messages.at(-1).type,'start-desktop');assert.equal(f.messages.at(-1).actor,'local-admin');
   f.child.emit('message',{state:'ready',target:{id:'session-'+i}});await pending;
   f.child.emit('message',{state:'access_ready'});
  }
  assert.equal(f.forks.length,1);assert.equal(f.messages.filter(m=>m.type==='enable-desktop').length,1);
  assert.deepEqual(checks,['full','native'],'a retained worker rechecks desktop code without hashing Chromium again');
  await assert.rejects(f.runtime.enableDesktopAccess({workspace:'owned-workspace',approved:true}),/invalid_session/);
 }finally{await f.runtime.stop();}
 assert.equal((await f.runtime.desktopAccessStatus()).enabled,false);
 assert.equal(fixture().runtime.desktopAccess,undefined,'restart cannot restore permission');
});

test('a native policy choice needs one local decision and a busy task keeps its controller',async()=>{
 const workspace='owned-workspace',menu={mode:'scoped_changes',locale:'en',x:42,y:120};
 for(const choice of ['ask_every_time','scoped_changes','settings','dismissed']){
  const f=fixture({identity:desktopIdentity,principal:async()=>'owner'});
  const browserGrant={workspace};f.runtime.browserAccess=browserGrant;
  const picked=f.runtime.chooseDesktopPolicy(workspace,menu);await tick();
  assert.equal(f.messages.filter(message=>message.type==='choose-desktop-policy').length,1);
  assert.equal(f.messages.filter(message=>message.type==='enable-desktop').length,0);
  f.child.emit('message',{state:'policy_selected',choice});
  assert.deepEqual(await picked,{choice,enabled:false});
  await tick();
  assert.equal(f.runtime.ownsWorker,false);
  assert.equal(f.runtime.browserAccess,browserGrant);
 }
 const active=fixture();active.runtime.child=active.child;
 assert.deepEqual(await active.runtime.chooseDesktopPolicy(workspace,menu),{choice:'busy',enabled:false});
 assert.equal(active.runtime.child,active.child);assert.equal(active.forks.length,0);assert.equal(active.messages.length,0);
 const full=await fullAccessFixture();
 assert.deepEqual(await full.runtime.chooseDesktopPolicy(workspace,menu),{choice:'existing',enabled:true,workspace});
 assert.deepEqual(await full.runtime.enableDesktopAccess({workspace}),{enabled:true,workspace});
 assert.equal(full.forks.length,1);await full.runtime.stop();
});

test('dismissing a policy chooser waits for its native owner to release input before another can start',async()=>{
 const f=fixture({identity:desktopIdentity,principal:async()=>'owner'});
 const sent=[];f.child.postMessage=message=>sent.push(message.type);
 const menu={mode:'',locale:'en',x:10,y:10};
 const first=f.runtime.chooseDesktopPolicy('owned-workspace',menu);await tick();
 f.child.emit('message',{state:'policy_selected',choice:'dismissed'});await tick();
 assert.equal(f.runtime.ownsWorker,true);
 assert.deepEqual(await f.runtime.chooseDesktopPolicy('owned-workspace',menu),{enabled:false,choice:'busy'});
 assert.deepEqual(sent,['choose-desktop-policy','stop']);
 f.child.emit('exit',0);
 assert.equal((await first).choice,'dismissed');assert.equal(f.runtime.ownsWorker,false);
});
test('automatic desktop attachment cannot open first-use consent after a grant disappears',async()=>{
 const f=await fullAccessFixture();
 await f.runtime.stop();
 const workers=f.forks.length, commands=f.messages.length;
 await assert.rejects(f.runtime.startDesktop({...desktopRequest,reuseOnly:true}),/computer_desktop_consent_required/);
 await assert.rejects(f.runtime.startDesktop({...desktopRequest,reuseOnly:false}),/invalid_session/);
 assert.equal(f.forks.length,workers);
 assert.equal(f.messages.length,commands);
});
test('policy chooser verifies its native boot files, then verifies the full pack before any task attachment',async()=>{
 const checks=[];
 const f=fixture({identity:desktopIdentity,principal:async()=> 'local-admin',task:desktopTask,
   verifyMenu:async()=>{checks.push('menu');},verify:async()=>{checks.push('full');throw Error('pack_invalid');}});
 const choice=f.runtime.chooseDesktopPolicy('owned-workspace',{mode:'scoped_changes',locale:'en',x:10,y:15});
 await tick();assert.deepEqual(checks,['menu']);assert.equal(f.messages[0].type,'choose-desktop-policy');
 f.child.emit('message',{state:'access_ready'});await choice;
 await assert.rejects(f.runtime.startDesktop({...desktopRequest,reuseOnly:true}),/pack_invalid/);
 assert.deepEqual(checks,['menu','full']);
 assert.equal(f.messages.filter(m=>m.type==='start-desktop').length,0);
 await f.runtime.stop();
});
test('only an enabled Full desktop session requests the negotiated session lifetime',async()=>{
 const identity=async()=>({...await desktopIdentity(),capabilities:['task-desktop-sessions-v3','desktop-session-lifetime-v1']});
 for(const remembered of [false,true]){
   const requests=[];
   const overrides={identity,task:desktopTask,verify:async()=>{},pairing:async(_service,body)=>{requests.push(body);return {code};}};
   const f=remembered?await fullAccessFixture(overrides):fixture(overrides);
   try{
     const pending=f.runtime.startDesktop({...desktopRequest,...(remembered?{reuseOnly:true}:{})});await tick();
     assert.deepEqual(requests,[{protocol_version:3,run_id:desktopRun,input_id:'input-desktop',...(remembered?{session_bound:true}:{})}]);
     f.child.emit('message',{state:'ready',target:{id:'test-session',scope:'desktop'}});await pending;
   }finally{await f.runtime.stop();}
 }
});
test('actor/workspace change and stop during session consent revoke the owned permission',async()=>{
 for(const field of ['principal','identity']){
  const f=await fullAccessFixture();
  f.runtime[field]=async()=>field==='principal'?'different-actor':({...await desktopIdentity(),workspace_id:'different'});
  assert.equal((await f.runtime.desktopAccessStatus()).enabled,false);assert.equal(f.runtime.child,null);
 }
 const f=fixture({identity:desktopIdentity,principal:async()=> 'local-admin'});
 const pending=f.runtime.enableDesktopAccess({workspace:'owned-workspace'});const rejected=assert.rejects(pending,/computer_stopped/);await tick();
 await f.runtime.stop();f.child.emit('message',{state:'access_ready'});await rejected;assert.equal(f.runtime.desktopAccess,null);
});
test('a Full session attaches on the same host under the stricter saved task policy',async()=>{
 for(const mode of ['ask_every_time','scoped_changes']){
  const pair=[];
  const f=await fullAccessFixture({task:async()=>({...await desktopTask(),requested_computer_approval_mode:mode}),pairing:async(_service,body)=>{pair.push(body);return {code};}});
  try{
   const attaching=f.runtime.startDesktop({...desktopRequest,reuseOnly:true});await tick();
   assert.equal(f.messages.at(-1).approvalMode,mode);assert.equal(pair[0].session_bound,undefined);
   f.child.emit('message',{state:'ready',target:{id:'task-session',scope:'desktop'}});await attaching;
   const inspected=await f.runtime.chooseDesktopPolicy(desktopRequest.workspace,{mode:'full_task',locale:'en',x:0,y:0},undefined,
     ()=>assert.fail('a running task must remain read-only during inspection'));
   assert.deepEqual(inspected,{choice:'task',enabled:false,workspace:desktopRequest.workspace,approvalMode:mode});
   assert.equal(f.forks.length,1);
  }finally{await f.runtime.stop();}
 }
});
test('first task review supports one task or this session without opening another permission window',async()=>{
 for(const remember of [false,true]){
  const owner={service:'http://127.0.0.1:11611',workspace:desktopRequest.workspace,actor:'local-admin'};
  const f=fixture({identity:desktopIdentity,principal:async()=>owner.actor,
   task:async(_service,runId)=>({...await desktopTask(),run_id:runId,requested_computer_approval_mode:'scoped_changes'})});
  try{
   const first=f.runtime.startDesktop(desktopRequest);await tick();
   assert.deepEqual(f.messages[0].reviewOwner,owner);assert.equal(f.runtime.desktopAccess,undefined);
   const ids={runId:desktopRun,requestId:desktopRequest.requestId};
   f.child.emit('message',{state:'ready',target:{id:'task-session',scope:'desktop'},...ids,...(remember?{sessionRemembered:true}:{})});
   await first;
   const menu=await f.runtime.chooseDesktopPolicy(owner.workspace,{mode:'scoped_changes',locale:'en',x:0,y:0});
   if(!remember){assert.deepEqual(menu,{choice:'task',workspace:owner.workspace,enabled:false,approvalMode:'scoped_changes'});continue;}
   assert.deepEqual(menu,{choice:'existing',workspace:owner.workspace,enabled:true});
   f.child.emit('message',{state:'access_ready',...ids});
   const next=f.runtime.startDesktop({...desktopRequest,runId:'run-'+'b'.repeat(32),reuseOnly:true});await tick();
   assert.equal(f.messages.at(-1).approvalMode,'scoped_changes');assert.equal(f.messages.at(-1).reviewOwner,undefined);
   f.child.emit('message',{state:'ready',target:{id:'next-session',scope:'desktop'},...ids,runId:'run-'+'b'.repeat(32)});
   await next;
  }finally{await f.runtime.stop();}
  assert.equal(f.forks.length,1);assert.equal(f.messages.some(m=>m.type==='enable-desktop'),false);
 }
});
test('a temporary ownership lookup denies attachment and preserves the native grant for a verified retry',async()=>{
 let reachable=true;
 const f=await fullAccessFixture({principal:async()=>{if(!reachable)throw Error('service_unavailable');return 'local-admin';}});
 try{
  reachable=false;
  assert.deepEqual(await f.runtime.desktopAccessStatus(),{enabled:false});
  await assert.rejects(f.runtime.startDesktop({...desktopRequest,reuseOnly:true}),/service_unavailable/);
  assert.equal(f.messages.filter(m=>m.type==='start-desktop'||m.type==='stop').length,0);
  reachable=true;
  const attaching=f.runtime.startDesktop({...desktopRequest,reuseOnly:true});await tick();
  f.child.emit('message',{state:'ready',target:{id:'task-session',scope:'desktop'}});await attaching;
  assert.equal(f.forks.length,1);assert.equal(f.messages.filter(m=>m.type==='enable-desktop').length,1);
 }finally{await f.runtime.stop();}
});
test('an older private worker keeps Full consent when it cannot attach a stricter task',async()=>{
 const f=fixture({identity:desktopIdentity,principal:async()=>'owner',task:async()=>({...await desktopTask(),requested_computer_approval_mode:'scoped_changes'})});
 try{
  const enable=f.runtime.enableDesktopAccess({workspace:desktopRequest.workspace});await tick();
  f.child.emit('message',{state:'access_ready'});await enable;
  await assert.rejects(f.runtime.startDesktop({...desktopRequest,reuseOnly:true}),/consent_required/);
  assert.equal((await f.runtime.desktopAccessStatus()).enabled,true);
  assert.deepEqual(f.messages.map(m=>m.type),['enable-desktop']);
 }finally{await f.runtime.stop();}
});
test('task desktop refuses protocol skew and limited-scope expansion before spawning',async()=>{
 for(const overrides of [{task:desktopTask},{identity:desktopIdentity,task:async()=>({...await desktopTask(),requested_computer_scope:'selected_window'})}]){
  const f=fixture(overrides);await assert.rejects(f.runtime.startDesktop(desktopRequest),/upgrade_required|scope_violation/);assert.equal(f.forks.length,0);
 }
});
test('stopping during saved-task lookup cannot produce a late desktop consent',async()=>{
 let release;const f=fixture({identity:desktopIdentity,task:()=>new Promise(resolve=>{release=resolve;}),verify:async()=>{}});
 const pending=f.runtime.startDesktop(desktopRequest);const rejection=assert.rejects(pending,/computer_stopped/);await tick();
 await f.runtime.stopAccess({requestId:'input-desktop'});release(await desktopTask());await rejection;assert.equal(f.forks.length,0);
});
test('computer deep links carry no service, credentials, target or command',()=>{
 assert.equal(isComputerLink('offgrid://computer'),true);
 for(const value of ['offgrid://computer?code=secret','offgrid://computer/run','offgrid://computer#command','https://computer']) assert.equal(isComputerLink(value),false);
 for(const value of ['http://example.com','https://user:password@example.com','https://127.0.0.1','https://[::1]','https://router.local']) assert.throws(()=>validateTarget(value));
 assert.equal(validateTarget('https://example.com'),'https://example.com');
 assert.throws(()=>validateTarget('forecast tomorrow'),{message:'target_invalid'});
 assert.equal(validateTarget('offgrid-demo://research'),'demo');
 for(const value of ['offgrid-demo://other','offgrid-demo://research/extra','offgrid-demo://research?site=example.com'])assert.throws(()=>validateTarget(value));
 assert.equal(validateTarget('https://example.com/path?q=1#section'),'https://example.com/path?q=1#section');
 const main=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 assert.match(main,/const usesSystemIntegration = !customHome && !installerTest;/);
 assert.match(main,/if\(app\.isPackaged && usesSystemIntegration\) app\.setAsDefaultProtocolClient/);
 assert.match(main,/require\(app\.isPackaged \? '\.\/computer-pack\/pack\.cjs'/);
 assert.doesNotMatch(main,/require\(path\.join\(root,'pack\.cjs'\)\)/);
});

test('saved-task handoff accepts only an opaque task ID and never task instructions',()=>{
 const task='run-'+'a'.repeat(32);
 assert.deepEqual(parseComputerLink(`offgrid://computer?task=${task}`),{task});
 for(const link of [`offgrid://computer?task=${task}&task=${task}`,`offgrid://computer?task=${task}&approval=full_task`,'offgrid://computer?task=open-notepad','offgrid://evil/computer','offgrid://user:secret@computer',`offgrid://computer?task=${task}#run`])assert.equal(parseComputerLink(link),null);
 const main=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 assert.match(main,/#\/agents\/task\/\$\{computerRequested.task\}/);
});

test('packaged desktop includes the trusted application launcher',()=>{
 const packageJSON=JSON.parse(fs.readFileSync(path.join(__dirname,'../package.json'),'utf8'));
 assert.ok(packageJSON.build.files.includes('application-launcher.js'));
});

test('normal desktop launches always reconnect to the authoritative workspace',()=>{
 const main=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 assert.match(main,/runtime\.connect\(false\)/);
 assert.doesNotMatch(main,/desktop-connection\.json|nextWorkspace|connection-isolated/);
 // Recovery remains explicit and session-scoped; it is never remembered.
 assert.match(main,/startup-local/);
 assert.doesNotMatch(main,/rememberConnection/);
});

test('native picker uses one owned controller and pairs only the chosen returned target',async()=>{
 const f=fixture();const pending=f.runtime.discoverNative({workspace:'owned-workspace'});await tick();
 assert.equal(f.forks.length,1);assert.match(f.forks[0][0],/native-managed.cjs$/);
 assert.equal(f.messages[0].type,'discover');assert.equal(f.messages[0].code,undefined);
 await assert.rejects(f.runtime.start(request),/session_active/);
 f.child.emit('message',{state:'selecting',targets:[{id:'target',title:'Actual application',driver:'windows-uia'}]});
 assert.equal((await pending).targets[0].id,'target');
 await assert.rejects(f.runtime.startNative({workspace:'owned-workspace',target:'invented'}),/stale_target/);
 const started=f.runtime.startNative({workspace:'owned-workspace',target:'target'});await tick();
 assert.deepEqual(f.messages.at(-1),{type:'start-native',target:'target',code,approvalMode:'scoped_changes'});
 f.child.emit('message',{state:'ready',target:{id:'session',origin:'Actual application',driver:'windows-uia'}});
 assert.equal((await started).target.id,'session');await f.runtime.stop();assert.equal(f.runtime.child,null);
});

test('native discovery requires administrator access and cancels without launching a late worker',async()=>{
 const denied=fixture({pairing:async()=>{throw Error('pairing_failed');}});
 await assert.rejects(denied.runtime.discoverNative({workspace:'owned-workspace'}),/pairing_failed/);assert.equal(denied.forks.length,0);
 let release;const pendingVerify=new Promise(resolve=>release=resolve);
 const f=fixture({verify:()=>pendingVerify});const started=f.runtime.discoverNative({workspace:'owned-workspace'});await tick();
 await f.runtime.stop();release();await started;assert.equal(f.forks.length,0);
});

test('launch picker refreshes the same unpaired worker and replaces stale window choices', async () => {
  const child = new EventEmitter();
  const port = new EventEmitter();
  const calls = [];
  child.postMessage = data => queueMicrotask(() => port.emit('message', {data}));
  port.postMessage = message => queueMicrotask(() => child.emit('message', message));
  class TestWorker {
    async start() { calls.push('start'); }
    async request(kind) {
      assert.equal(kind, 'targets');
      calls.push(kind);
      return [{identity: {id: `window-${calls.length}`, driver: 'linux-atspi'}, title: 'Example editor'}];
    }
    async stop() { calls.push('stop'); }
  }
  const f = fixture({fork() {
    require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../computer/native-managed.cjs'), 'utf8'), {
      require: name => name === './native-worker.cjs' ? {NativeWorker: TestWorker} : require(name),
      __dirname: 'fixture-pack', process: {env:{},parentPort: port, exit: code => child.emit('exit', code)},
    });
    return child;
  }});
  const request = {workspace: 'owned-workspace', requestId: 'input-picker'};
  try {
    const first = await f.runtime.discoverNative(request);
    await assert.rejects(f.runtime.discoverNative({...request, requestId:'input-other'}), /session_active/);
    const next = await f.runtime.discoverNative(request);
    assert.deepEqual(calls, ['start', 'targets', 'targets']);
    assert.notEqual(next.targets[0].id, first.targets[0].id);
    await assert.rejects(f.runtime.startNative({...request, target:first.targets[0].id}), /stale_target/);
  } finally {
    await f.runtime.stop();
  }
  assert.deepEqual(calls, ['start', 'targets', 'targets', 'stop']);
});

test('scoped stop cannot revoke a different task and cancels only its own pending startup',async()=>{
 for(const method of ['start','discoverNative']) {
   let release;const verification=new Promise(resolve=>release=resolve);
   const f=fixture({verify:()=>verification});
   const args=method==='start'?request:{workspace:'owned-workspace'};
   const pending=f.runtime[method]({...args,requestId:'input-owned'});await tick();
   const generation=f.runtime.generation;
   assert.equal((await f.runtime.stopAccess({requestId:'input-other'})).state,'not_owned');
   assert.equal(f.runtime.generation,generation);
   assert.equal((await f.runtime.stopAccess({requestId:'input-owned'})).state,'stopped');
   release();await pending;assert.equal(f.forks.length,0);
 }
});

test('scoped native control binds discovery and start to the same access request',async()=>{
 const f=fixture();const args={workspace:'owned-workspace',requestId:'input-owned'};
 const discovery=f.runtime.discoverNative(args);await tick();
 f.child.emit('message',{state:'selecting',targets:[{id:'target',title:'Editor'}]});await discovery;
 await assert.rejects(f.runtime.startNative({...args,requestId:'input-other',target:'target'}),/stale_target/);
 assert.equal((await f.runtime.stopAccess({requestId:'input-other'})).state,'not_owned');
 const started=f.runtime.startNative({...args,target:'target'});await tick();
 f.child.emit('message',{state:'ready',target:{id:'session-owned',origin:'Editor'}});await started;
 assert.equal((await f.runtime.stopAccess({session:'session-other'})).state,'not_owned');
 assert.equal(f.runtime.child,f.child);
 assert.equal((await f.runtime.stopAccess({session:'session-owned'})).state,'stopped');
 assert.equal(f.runtime.child,null);
 assert.throws(()=>f.runtime.stopAccess({}),/invalid_session/);
 assert.throws(()=>f.runtime.stopAccess({requestId:'input-owned',session:'session-owned'}),/invalid_session/);
});

test('scoped browser stop cannot terminate a replacement session',async()=>{
 const f=fixture();const pending=f.runtime.start({...request,requestId:'input-new'});await tick();
 f.child.emit('message',{state:'ready',target:{id:'session-new',origin:'offgrid-demo://research'}});await pending;
 assert.equal((await f.runtime.stopAccess({requestId:'input-old'})).state,'not_owned');
 assert.equal((await f.runtime.stopAccess({session:'session-old'})).state,'not_owned');
 assert.equal(f.messages.some(m=>m.type==='stop'),false);
 await f.runtime.stopAccess({requestId:'input-new'});
 assert.equal(f.runtime.child,null);
});

test('native discovery refuses an older backend without pretending native support exists',async()=>{
 const f=fixture({identity:async()=>({product:'offgrid',api_version:2,workspace_id:'owned-workspace'})});
 await assert.rejects(f.runtime.discoverNative({workspace:'owned-workspace'}),/computer_upgrade_required/);
 assert.equal(f.forks.length,0);assert.equal(f.messages.length,0);
});
test('native consent refusal and workspace mismatch cannot spawn a browser',async()=>{
 const denied=fixture({confirm:async()=>false});
 assert.equal((await denied.runtime.start(request)).code,'consent_declined');
 assert.equal(denied.forks.length,0);
 const mismatch=fixture();
 await assert.rejects(mismatch.runtime.start({...request,workspace:'other'}),/workspace_changed/);
 assert.equal(mismatch.confirmations(),0);assert.equal(mismatch.forks.length,0);
 await assert.rejects(mismatch.runtime.start({...request,command:'shell'}),/invalid_session/);
});

test('trusted routing is explicit, locally confirmed, and cannot be selected by arbitrary worker arguments',async()=>{
 let received;
 const f=fixture({confirm:async(...args)=>{received=args;return false;}});
 const requested={origin:'https://example.com/article?q=1',workspace:'owned-workspace',networkMode:'trusted-vpn'};
 assert.equal((await f.runtime.start(requested)).code,'consent_declined');
 assert.deepEqual(received,[requested.origin,'http://127.0.0.1:11611','trusted-vpn','scoped_changes',{origins:['https://example.com'],maxTabs:1}]);
 assert.equal(f.forks.length,0);
 for(const invalid of ['automatic','proxy','',true]) await assert.rejects(f.runtime.start({...requested,networkMode:invalid}),/network_mode_invalid/);
 await assert.rejects(f.runtime.start({...requested,proxy:'http://127.0.0.1:9999'}),/invalid_session/);
 await assert.rejects(f.runtime.start({...request,networkMode:'trusted-vpn'}),/network_mode_invalid/);
 const accepted=fixture();const pending=accepted.runtime.start(requested);await tick();
 assert.equal(accepted.messages[0].networkMode,'trusted-vpn');assert.equal(accepted.messages[0].origin,requested.origin);
 accepted.child.emit('message',{state:'ready',target:{id:'session',origin:'https://example.com'}});await pending;await accepted.runtime.stop();
});

test('unresponsive companion shutdown is bounded without falsely acknowledging stop or losing ownership',async()=>{
 const f=fixture({stopGraceMs:5,stopAckMs:5});
 const started=f.runtime.start(request);await tick();
 f.child.emit('message',{state:'ready',target:{id:'session',origin:'offgrid-demo://research'}});await started;
 f.child.postMessage=()=>{};let kills=0;f.child.kill=()=>{kills++;return true;};
 const result=await f.runtime.stop();
 assert.equal(result.code,'stop_unconfirmed');assert.equal(f.runtime.child,f.child);assert.equal(kills,1);
 await assert.rejects(f.runtime.start(request),/session_active/);
 f.child.emit('exit',1);assert.equal(f.runtime.child,null);
});
test('owned companion receives secrets only over IPC and stops independently of the service',async()=>{
 const f=fixture();const started=f.runtime.start(request);await tick();
 assert.deepEqual(f.forks[0][1],[]);assert.equal(f.forks[0][2].stdio,'ignore');
 assert.equal(JSON.stringify(f.forks).includes(code),false);
 assert.equal(f.messages[0].code,code);
 await assert.rejects(f.runtime.start(request),/session_active/);
 f.child.emit('message',{state:'ready',target:{id:'session',origin:'offgrid-demo://research'}});
 assert.equal((await started).state,'ready');
 await f.runtime.stop();assert.equal(f.runtime.child,null);assert.equal(f.runtime.state.state,'stopped');
 assert.equal(f.messages.at(-1).type,'stop');
});
test('upload grants stay in trusted IPC and reject changed or renderer-shaped values',async()=>{
 const upload={id:'b'.repeat(32),name:'research.pdf',path:path.resolve('private-selection.pdf'),size:42,sha256:'c'.repeat(64)};
 const f=fixture();const started=f.runtime.start({...request,upload});await tick();
 assert.deepEqual(f.messages[0].upload,upload);
 assert.equal(JSON.stringify(f.forks).includes(upload.path),false);
 f.child.emit('message',{state:'ready',target:{id:'session',origin:'offgrid-demo://research'}});await started;await f.runtime.stop();
 for(const invalid of [{...upload,path:'relative.pdf'},{...upload,id:'public-path'},{...upload,size:513*1024*1024},{...upload,extra:'authority'}]) {
   await assert.rejects(fixture().runtime.start({...request,upload:invalid}),/computer_upload_invalid/);
 }
});
test('stop during identity or pack verification cannot launch later',async()=>{
 for(const stage of ['identity','verify']) {
   let release; const waiting=new Promise(resolve=>release=resolve);
   const f=fixture({[stage]:async()=>{await waiting;return {product:'offgrid',api_version:2,workspace_id:'owned-workspace'};}});
   const pending=f.runtime.start(request);await tick();await f.runtime.stop();release();await pending;
   assert.equal(f.forks.length,0);assert.equal(f.runtime.state.state,'stopped');
 }
});
test('corrupt runtime fails before spawning and all nine shared dictionaries agree',async()=>{
 const f=fixture({verify:async()=>{throw Error('pack_invalid');}});
 await assert.rejects(f.runtime.start(request),/pack_invalid/);assert.equal(f.forks.length,0);
 assert.equal(Object.keys(copy).length,9);
 for(const locale of Object.values(copy)){assert.deepEqual(Object.keys(locale).sort(),Object.keys(copy.en).sort());assert.equal(locale.actions.length,7);assert.equal(locale.checkboxStates.length,2);}
});

test('enrollment happens after local consent and pack verification; rejected authorization spawns nothing',async()=>{
 const sequence=[];
 const f=fixture({confirm:async()=>{sequence.push('consent');return true;},verify:async()=>{sequence.push('verified');},pairing:async()=>{sequence.push('enrollment');throw Error('pairing_failed');}});
 await assert.rejects(f.runtime.start(request),/pairing_failed/);
 assert.deepEqual(sequence,['consent','verified','enrollment']);assert.equal(f.forks.length,0);
 const denied=fixture({confirm:async()=>false,pairing:async()=>{throw Error('must not enroll');}});
 assert.equal((await denied.runtime.start(request)).code,'consent_declined');
});

test('browser scope rejects injected destinations and bounds canonical public origins',()=>{
 const target='https://example.com/article?q=1';
 assert.deepEqual(validateAdditionalOrigins(['https://cdn.example.com','https://research.example.org:8443'],target),['https://cdn.example.com','https://research.example.org:8443']);
 assert.deepEqual(validateAdditionalOrigins(['https://xn--bcher-kva.example.com'],target),['https://xn--bcher-kva.example.com']);
 assert.throws(()=>validateAdditionalOrigins(['https://bücher.example.com'],target),/computer_browser_scope_invalid/);
 assert.throws(()=>validateAdditionalOrigins([`https://${'a'.repeat(505)}.com`],target),/computer_browser_scope_invalid/);
 for(const bad of [null,'https://cdn.example.com',{},['https://example.com'],['https://cdn.example.com','https://cdn.example.com'],['https://cdn.example.com/'],['https://cdn.example.com/path'],['https://cdn.example.com?x=1'],['https://cdn.example.com#login'],['https://user:secret@cdn.example.com'],['http://cdn.example.com'],['https://127.0.0.1'],['https://[::1]'],['https://2130706433'],['https://router.local'],['https://x.internal'],['https://*.example.com'],['https://example.com.'],['https://safe.example.com\nhttps://hidden.example.com'],Array.from({length:16},(_,i)=>`https://site${i}.example.com`)])assert.throws(()=>validateAdditionalOrigins(bad,target),/computer_browser_scope_invalid/);
 assert.throws(()=>validateAdditionalOrigins(['https://example.com'],'demo'),/computer_browser_scope_invalid/);
});

test('browser workspace consent shows the exact origin set and only launches its immutable selection',async()=>{
 let received,release;const consent=new Promise(resolve=>release=resolve);
 const payload={origin:'https://example.com/article',additionalOrigins:['https://cdn.example.com'],workspace:'owned-workspace',approvalMode:'full_task'};
 const f=fixture({identity:async()=>({product:'offgrid',api_version:2,workspace_id:'owned-workspace',capabilities:['browser-workspace-v1']}),confirm:async(...args)=>{received=args;return consent;}});
 const started=f.runtime.start(payload);await tick();
 assert.deepEqual(received[4],{origins:['https://example.com','https://cdn.example.com'],maxTabs:8});
 assert.equal(f.forks.length,0);assert.equal(Object.isFrozen(received[4].origins),true);
 payload.additionalOrigins[0]='https://evil.example.com';payload.workspace='other';payload.approvalMode='ask_every_time';release(true);await tick();
 assert.deepEqual(f.messages[0].additionalOrigins,['https://cdn.example.com']);assert.equal(f.messages[0].workspace,'owned-workspace');assert.equal(f.messages[0].approvalMode,'full_task');assert.equal(f.messages[0].expectedBrowserWorkspace,true);
 f.child.emit('message',{state:'ready',target:{id:'session',origin:'https://example.com'}});await started;await f.runtime.stop();
 const main=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 assert.match(main,/scope\.origins\.join\('\\n'\)/);assert.match(main,/scope\.maxTabs===8\?text\.workspaceConsent:text\.consentBody/);
});

test('browser additional scope is rejected by old services before consent, enrollment or launch',async()=>{
 let pairs=0;const f=fixture({pairing:async()=>{pairs++;return {code};}});
 await assert.rejects(f.runtime.start({origin:'https://example.com',additionalOrigins:['https://cdn.example.com'],workspace:'owned-workspace'}),/computer_browser_workspace_unsupported/);
 await assert.rejects(f.runtime.start({origin:'https://example.com',workspace:'owned-workspace',expectedBrowserWorkspace:true}),/invalid_session/);
 assert.equal(f.confirmations(),0);assert.equal(pairs,0);assert.equal(f.forks.length,0);
 const pending=f.runtime.start({origin:'https://example.com',workspace:'owned-workspace'});await tick();
 assert.equal(f.messages[0].additionalOrigins,undefined);assert.equal(f.messages[0].expectedBrowserWorkspace,false);f.child.emit('message',{state:'ready',target:{id:'legacy',origin:'https://example.com'}});await pending;await f.runtime.stop();
});

// Real host controller, synthetic task records, owner dialog and disposable
// child processes. Each successful start must enroll a distinct run/input.
function rememberedBrowserFixture(t,approvalMode='full_task'){
 const f={dialogs:[],pairs:[],children:[],actor:'actor-a',workspace:'owned',decision:'remember',tasks:new Map(),sequence:0};
 const capabilities=['browser-discovery-v1','browser-workspace-v1','browser-structured-v1','browser-file-transfers-v1','browser-task-pairing-v1'];
 f.runtime=new ComputerRuntime({root:'test-pack',directory:'test-state',service:()=> 'http://127.0.0.1:11611',
   identity:async()=>({product:'offgrid',api_version:2,workspace_id:f.workspace,capabilities}),
   principal:async()=>f.actor,task:async(_service,id)=>f.tasks.get(id),
   pairing:async(_service,binding)=>{f.pairs.push(binding);return {code};},
   confirm:async(...args)=>{f.dialogs.push(args);return args[5]?f.decision:f.decision!==false;},
   fork:()=>{
     const child=new EventEmitter();f.children.push(child);
     child.postMessage=m=>{
       if(m.type==='stop')return queueMicrotask(()=>child.emit('exit',0));
       child.command=m;
       queueMicrotask(()=>child.emit('message',{state:'ready',target:{id:'browser-'+f.children.length,origin:new URL(m.origin).origin}}));
     };
     queueMicrotask(()=>child.emit('message',{state:'booted',browserFileBindingProtocol:1}));
     return child;
   }
 });
 f.request=(extra={})=>{
   const n=++f.sequence;
   const req={workspace:f.workspace,runId:'run-'+n.toString(16).padStart(32,'0'),requestId:'input-'+n,
     origin:'https://weather.example/forecast',approvalMode,...extra};
   f.tasks.set(req.runId,{run_id:req.runId,status:'waiting_for_input',requested_computer_approval_mode:req.approvalMode,
     pending_input:{id:req.requestId,kind:'computer',mode:'browser',url:req.origin}});
   return req;
 };
 f.close=()=>f.children.at(-1).emit('exit',0);
 t.after(()=>f.runtime.stop());
 return f;
}

test('preparing approved sites in the composer opens the first requested page without another dialog',async t=>{
  const f=rememberedBrowserFixture(t,'scoped_changes');
  const request={workspace:f.workspace,approvalMode:'scoped_changes',networkMode:'trusted-vpn',
    origins:['https://weather.example','https://data.example']};
  const prepared=await f.runtime.prepareBrowserAccess(request);
  assert.deepEqual(prepared.origins,request.origins);
  assert.equal(f.dialogs.length,1);
  assert.equal(f.dialogs[0][6],true);
  assert.equal(f.children.length,0);
  assert.equal(f.pairs.length,0);
  assert.equal((await f.runtime.prepareBrowserAccess(request)).enabled,true);
  assert.equal(f.dialogs.length,1);
  const first=f.request({origin:'https://weather.example/forecast?day=Saturday',networkMode:'trusted-vpn',
    additionalOrigins:['https://data.example'],reuseOnly:true});
  assert.equal((await f.runtime.start(first)).state,'ready');
  assert.equal(f.children.length,1);
  assert.equal(f.pairs.length,1);
  assert.equal(f.dialogs.length,1);
  f.close();
  await f.runtime.prepareBrowserAccess({...request,origins:['https://weather.example']});
  await assert.rejects(f.runtime.start(first),/computer_browser_consent_required/);
  await assert.rejects(f.runtime.start({...first,additionalOrigins:[]}),/computer_handoff_unconfirmed/);
  assert.equal(f.children.length,1);
});

test('site setup refuses invalid scopes and cannot outlive a denial, Stop or account change',async t=>{
  for(const reason of ['invalid','declined','stop','account']){
    await t.test(reason,async t=>{
      const f=rememberedBrowserFixture(t);
      const request={workspace:f.workspace,approvalMode:'full_task',networkMode:'direct',origins:['https://weather.example']};
      if(reason==='invalid'){
        for(const change of [{origins:[]},{origins:['https://127.0.0.1']},{origins:['https://weather.example/path']},
          {origins:['https://weather.example','https://weather.example']},{approvalMode:'ask_every_time'},{upload:'file'}]){
          await assert.rejects(f.runtime.prepareBrowserAccess({...request,...change}),/computer_browser_scope_invalid/);
        }
        assert.equal(f.dialogs.length,0);
      }else{
        let finish;
        f.runtime.confirm=()=>new Promise(resolve=>{finish=resolve;});
        const preparing=f.runtime.prepareBrowserAccess(request);await tick();
        if(reason==='stop')await f.runtime.stop();
        if(reason==='account')f.actor='another-account';
        finish(reason==='declined'?false:'remember');
        await assert.rejects(preparing,/consent_declined|computer_stopped|computer_browser_scope_changed/);
      }
      assert.equal((await f.runtime.browserSessionAccessStatus()).enabled,false);
      assert.equal(f.children.length,0);
      assert.equal(f.pairs.length,0);
    });
  }
});

test('remembered site consent opens a fresh task-scoped browser with the requested subset',async t=>{
 for(const mode of ['full_task','scoped_changes']){
   const f=rememberedBrowserFixture(t,mode);
   const original=f.request({additionalOrigins:['https://data.example']});
   assert.equal((await f.runtime.start(original)).state,'ready');f.close();
   assert.equal(f.dialogs.length,1);assert.deepEqual(f.dialogs[0][5],{actor:'actor-a',workspace:'owned'});
   const status=await f.runtime.browserSessionAccessStatus();
   assert.deepEqual(status.origins,['https://weather.example','https://data.example']);assert.ok(status.expiresAt>Date.now());
   const next=f.request({origin:'https://data.example/saturday',reuseOnly:true});
   assert.equal((await f.runtime.start(next)).state,'ready');f.close();
   assert.equal(f.dialogs.length,1);assert.equal(f.children.length,2);
   assert.equal(f.children[1].command.additionalOrigins,undefined);
   assert.deepEqual(f.pairs.map(p=>[p.run_id,p.input_id]),[[original.runId,original.requestId],[next.runId,next.requestId]]);
   await assert.rejects(f.runtime.start(next),/computer_handoff_unconfirmed/);
   assert.equal(f.children.length,2);
   await f.runtime.stop();
   assert.deepEqual(await f.runtime.browserSessionAccessStatus(),{enabled:false});
   await assert.rejects(f.runtime.start(f.request({reuseOnly:true})),/computer_browser_consent_required/);
   assert.equal(f.dialogs.length,1);
 }
});

test('remembered browser consent resists policy, site, owner and saved destination changes',async t=>{
 for(const change of ['one-time','ask','missing-initial','origin','additional','network','policy','actor','workspace','expired','different-request-url','foreign-input']){
   await t.test(change,async t=>{
     const f=rememberedBrowserFixture(t,change==='ask'?'ask_every_time':'full_task');
     if(change==='one-time')f.decision=true;
     if(change!=='missing-initial'){await f.runtime.start(f.request());f.close();}
     const approved=f.dialogs.length,launched=f.children.length;
     if(change==='actor')f.actor='other';
     if(change==='workspace')f.workspace='elsewhere';
     if(change==='expired')f.runtime.browserAccess=Object.freeze({...f.runtime.browserAccess,expiresAt:0});
     const req=f.request({reuseOnly:true,...(change==='origin'?{origin:'https://other.example/page'}:{}),
       ...(change==='additional'?{additionalOrigins:['https://other.example']}:{}),
       ...(change==='network'?{networkMode:'trusted-vpn'}:{}),
       ...(change==='policy'?{approvalMode:'ask_every_time'}:{})});
     if(change==='different-request-url')f.tasks.get(req.runId).pending_input.url='https://weather.example/different';
     if(change==='foreign-input')f.tasks.get(req.runId).pending_input.id='input-other';
     await assert.rejects(f.runtime.start(req),/computer_browser_consent_required|computer_scope_violation|computer_stopped/);
     assert.equal(f.dialogs.length,approved);assert.equal(f.children.length,launched);assert.equal(f.pairs.length,launched);
     if(['one-time','ask','expired','policy','actor','workspace','missing-initial'].includes(change))assert.equal((await f.runtime.browserSessionAccessStatus()).enabled,false);
   });
 }
});

test('local Stop cancels a quiet browser check and clears its idle site grant',async t=>{
 const f=rememberedBrowserFixture(t);
 await f.runtime.start(f.request());f.close();
 const identity=f.runtime.identity;
 let unblock;
 f.runtime.identity=async service=>{await new Promise(resolve=>{unblock=resolve;});return identity(service);};
 const attempt=f.runtime.start(f.request({reuseOnly:true}));
 await tick();
 const rejected=assert.rejects(attempt,/computer_stopped/);
 await f.runtime.stop();unblock();await rejected;
 assert.equal(f.children.length,1);assert.equal(f.pairs.length,1);assert.equal(f.dialogs.length,1);
 assert.deepEqual(await f.runtime.browserSessionAccessStatus(),{enabled:false});
});

test('browser consent expires when service, workspace, actor or tab capability changes',async()=>{
 for(const changed of ['service','workspace','actor','capability']){
  let checks=0,pairs=0,actorChecks=0,serviceChecks=0;
  const f=fixture({
   service:()=>{serviceChecks++;return changed==='service'&&serviceChecks>1?'http://127.0.0.1:11612':'http://127.0.0.1:11611';},
   identity:async()=>{checks++;return {product:'offgrid',api_version:2,workspace_id:changed==='workspace'&&checks>1?'other':'owned-workspace',capabilities:changed==='capability'&&checks>1?[]:['browser-workspace-v1']};},
   principal:async()=>{actorChecks++;return changed==='actor'&&actorChecks>1?'other-user':'user';},
   pairing:async()=>{pairs++;return {code};}
  });
  await assert.rejects(f.runtime.start({origin:'https://example.com',additionalOrigins:['https://cdn.example.com'],workspace:'owned-workspace'}),/computer_browser_scope_changed/);
  assert.equal(pairs,0,changed);assert.equal(f.forks.length,0,changed);
 }
});

test('all supported locales contain browser scope consent, errors and tab labels',()=>{
 const registry=require('../language-registry.json');const {localizedCopy}=require('../locale-messages');
 for(const locale of Object.keys(registry)){
  const value=localizedCopy(copy,locale,'i18n/computer-experience:copy');
  for(const key of ['additionalSites','additionalSitesHint','invalidScope','workspaceConsent','scopeChanged','scopeUnsupported'])assert.ok(typeof value[key]==='string'&&value[key].trim(),`${locale}/${key}`);
  assert.equal(value.tabActions.length,4,locale);assert.ok(value.tabActions.every(label=>label.trim()),locale);
  if(locale!=='en')assert.notEqual(value.workspaceConsent,copy.en.workspaceConsent,locale);
 }
});

test('switching from Full to scoped permits a fresh local Full choice after dismissal',async()=>{
 const workers=[];
 const workspace=desktopRequest.workspace;
 const menu={mode:'scoped_changes',locale:'en',x:44,y:108};
 const {runtime}=fixture({
  identity:desktopIdentity,principal:async()=>'owner',
  fork:()=>{
   const worker=new EventEmitter();
   worker.commands=[];
   worker.postMessage=command=>{
    worker.commands.push(command.type);
    if(command.type==='stop')queueMicrotask(()=>worker.emit('exit',0));
   };
   workers.push(worker);
   queueMicrotask(()=>worker.emit('message',{state:'booted',desktopPolicyMenu:1,desktopTaskReview:1}));
   return worker;
  }
 });
 const choose=async nativeReply=>{
  const before=workers.length;
  const result=runtime.chooseDesktopPolicy(workspace,menu);
  await tick();
  assert.equal(workers.length,before+1);
  const worker=workers[before];
  assert.deepEqual(worker.commands,['choose-desktop-policy']);
  worker.emit('message',nativeReply);
  return result;
 };
 const full={choice:'full_task',enabled:true,workspace};
 try{
  assert.deepEqual(await choose({state:'access_ready',desktopPolicyReuse:1}),full);
  assert.equal((await runtime.chooseDesktopPolicy(workspace,menu)).choice,'existing');
  assert.equal((await runtime.stop()).state,'stopped');
  workers[0].emit('message',{state:'access_ready'});
  assert.equal((await runtime.desktopAccessStatus()).enabled,false);
  assert.deepEqual(await choose({state:'policy_selected',choice:'dismissed'}),{choice:'dismissed',enabled:false});
  assert.equal((await runtime.desktopAccessStatus()).enabled,false);
  assert.deepEqual(await choose({state:'access_ready',desktopPolicyReuse:1}),full);
  assert.deepEqual(await runtime.desktopAccessStatus(),{workspace,enabled:true});
 }finally{await runtime.stop();}
});

test('one packaged policy card can grant, inspect, downgrade and grant again',async()=>{
 const workers=[],seen=[],workspace=desktopRequest.workspace;
 const menu={locale:'en',mode:'scoped_changes',x:10,y:10};
 const {runtime,confirmations}=fixture({identity:desktopIdentity,principal:async()=>'owner',
   fork:(_module,_args,{env})=>{
     const worker=new EventEmitter();
     const commands=[];
     workers.push({env,commands});
     worker.postMessage=message=>{
       commands.push(message);
       if(message.type==='stop')queueMicrotask(()=>worker.emit('exit',0));
       if(message.type==='accept-desktop-policy')queueMicrotask(()=>worker.emit('message',{state:'access_ready',desktopPolicyReuse:1}));
     };
     queueMicrotask(()=>worker.emit('message',{state:'booted',desktopPanelReceipt:1}));
     return worker;
   }});
 const choose=choice=>runtime.chooseDesktopPolicy(workspace,menu,undefined,async(selected,signal)=>{
   assert.equal(signal.aborted,false);seen.push(selected);return choice;
 });
 try{
   for(const choice of ['settings','dismissed','ask_every_time']){
     assert.equal((await choose(choice)).choice,choice);assert.equal(workers.length,0);
   }
   assert.deepEqual(await choose('full_task'),{enabled:true,workspace,choice:'full_task'});
   menu.mode='full_task';
   assert.deepEqual(await choose('full_task'),{choice:'full_task',enabled:true,workspace,reused:true});
   assert.deepEqual(await choose('dismissed'),{choice:'dismissed',enabled:true,workspace});
   assert.deepEqual(await choose('scoped_changes'),{choice:'scoped_changes',enabled:false});
   assert.deepEqual(workers[0].commands.map(c=>c.type),['accept-desktop-policy','stop']);
   assert.equal((await runtime.desktopAccessStatus()).enabled,false);
   menu.mode='scoped_changes';
   assert.deepEqual(await choose('full_task'),{enabled:true,workspace,choice:'full_task'});
   assert.equal(workers.length,2);assert.equal(confirmations(),0);
   assert.deepEqual(seen,['scoped_changes','scoped_changes','scoped_changes','scoped_changes','full_task','full_task','full_task','scoped_changes']);
   for(const {env,commands:[accept]} of workers){
     assert.match(accept.receipt,/^[a-f0-9]{64}$/);
     assert.equal(accept.receipt,env.OFFGRID_DESKTOP_POLICY_RECEIPT);
     assert.deepEqual(JSON.parse(env.OFFGRID_DESKTOP_POLICY_BINDING),{service:'http://127.0.0.1:11611',workspace,actor:'owner'});
   }
   assert.notEqual(workers[0].env.OFFGRID_DESKTOP_POLICY_RECEIPT,workers[1].env.OFFGRID_DESKTOP_POLICY_RECEIPT);
 }finally{await runtime.stop();}
});

test('revocation or account change while choosing cannot start a fresh worker',async()=>{
 const workspace=desktopRequest.workspace;
 const menu={locale:'en',mode:'full_task',x:10,y:10};
 for(const interruption of ['Stop','account']){
   let principal='owner';
   const f=fixture({identity:desktopIdentity,principal:async()=>principal});
   const outcome=f.runtime.chooseDesktopPolicy(workspace,menu,undefined,async(selected,signal)=>{
     assert.equal(selected,''); // Unconfirmed Full has no check mark.
     if(interruption==='Stop'){await f.runtime.stop();assert.equal(signal.aborted,true);}
     else principal='changed';
     return 'full_task';
   });
   await assert.rejects(outcome,/computer_stopped|computer_scope_violation/);assert.equal(f.forks.length,0);
 }
});
