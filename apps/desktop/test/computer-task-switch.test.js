const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {ComputerRuntime}=require('../computer-runtime');

const workspace='workshop',service='http://127.0.0.1:11611',runId='run-'+'a'.repeat(32);
const nativeRequest={workspace,runId,requestId:'input-editor'};
const browserRequest={workspace,runId,requestId:'input-source',previousSession:'editor-session',origin:'https://forecast.example/harare',approvalMode:'full_task'};
const capabilities=['task-desktop-sessions-v3','browser-task-pairing-v1','browser-workspace-v1','browser-discovery-v1','browser-structured-v1','browser-file-transfers-v1'];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function saved(request,mode){
  return {run_id:request.runId,status:'waiting_for_input',prompt:'Workshop',requested_computer_scope:'desktop',requested_computer_approval_mode:'full_task',
    pending_input:{kind:'computer',mode,id:request.requestId,previous_session:request.previousSession,url:request.origin}};
}

async function editor(t){
  const {ManagedBrowserController}=await import('../../computer/managed-controller.mjs');
  const state={tasks:new Map([[runId,saved(nativeRequest,'desktop')]]),actor:'owner',consents:0,children:[],pairs:[]};
  const runtime=new ComputerRuntime({root:'fixture-pack',directory:'fixture-profile',service:()=>service,
    identity:async()=>({product:'offgrid',api_version:2,workspace_id:workspace,capabilities}),principal:async()=>state.actor,
    task:async(_url,run)=>state.tasks.get(run),
    confirm:async()=>{++state.consents;return true;},
    pairing:async(_url,body)=>{state.pairs.push(body);return {code:'b'.repeat(64)};},
    fork:script=>{
      const worker=new EventEmitter();worker.messages=[];
      let controller;
      if(script.endsWith('native-managed.cjs')){
        worker.postMessage=message=>{worker.messages.push(message);if(message.type==='stop')queueMicrotask(()=>worker.emit('exit',0));};
      }else{
        controller=new ManagedBrowserController({
          send:message=>queueMicrotask(()=>worker.emit('message',message)),
          exit:code=>queueMicrotask(()=>worker.emit('exit',code)),
          createSession:({emit})=>({
            async start({origin}){
              this.state='ready';
              this.running=new Promise(resolve=>{worker.complete=()=>{this.state='stopped';emit({state:'stopped'});resolve();};});
              return {id:'source-session',origin:new URL(origin).origin};
            },
            async stop(){worker.complete?.();}
          })
        });
        worker.postMessage=message=>{worker.messages.push(message);void controller.command(message).catch(assert.fail);};
      }
      worker.kill=()=>worker.emit('exit',0);
      state.children.push(worker);
      queueMicrotask(()=>controller?controller.boot():worker.emit('message',{state:'booted',desktopTaskEvents:1}));
      return worker;
    }
  });
  t.after(()=>runtime.stop());
  const enabling=runtime.enableDesktopAccess({workspace});await tick();
  const [native]=state.children;
  native.emit('message',{state:'access_ready'});await enabling;
  const opening=runtime.startDesktop(nativeRequest);await tick();
  native.emit('message',{state:'ready',runId,requestId:nativeRequest.requestId,target:{id:'editor-session',scope:'desktop'}});
  await opening;
  return {runtime,state,native};
}

async function openSource(f){
  f.state.tasks.set(runId,saved(browserRequest,'browser'));
  const opening=f.runtime.start(browserRequest);await tick();
  assert.equal(f.state.consents,0,'wait for actual native release');
  assert.equal(f.state.children.length,1);
  f.native.emit('message',{state:'access_ready',runId,requestId:nativeRequest.requestId});await tick();
  const browser=f.state.children[1];assert.ok(browser);
  assert.equal(f.state.consents,1);
  assert.equal(f.state.pairs.at(-1).previous_session,'editor-session');
  await opening;return browser;
}

test('a quiet check for a new site never releases or changes the active editor',async t=>{
  const f=await editor(t);
  f.state.tasks.set(runId,saved(browserRequest,'browser'));
  const previousState=f.runtime.state,previousGeneration=f.runtime.generation;
  const messages=f.native.messages.length;
  await assert.rejects(f.runtime.start({...browserRequest,reuseOnly:true}),/computer_browser_consent_required/);
  assert.equal(f.runtime.child,f.native);assert.equal(f.runtime.state,previousState);
  assert.equal(f.runtime.generation,previousGeneration);assert.equal(f.runtime.transition,undefined);
  assert.equal(f.native.messages.length,messages);assert.equal(f.state.consents,0);assert.equal(f.state.pairs.length,1);
});

test('same-task editor to browser and separate-run return use fresh grants and the original worker',async t=>{
  const f=await editor(t);
  const browser=await openSource(f);
  f.native.emit('message',{state:'ready',target:{id:'stale-editor'}});
  assert.equal(f.runtime.state.target.id,'source-session');
  assert.equal((await f.runtime.stopAccess({session:'editor-session'})).state,'not_owned');
  const next={...nativeRequest,runId:'run-'+'d'.repeat(32),requestId:'input-read-back'};
  f.state.tasks.set(next.runId,saved(next,'desktop'));
  await assert.rejects(f.runtime.startDesktop(next),/session_active/);
  f.state.tasks.set(runId,{run_id:runId,status:'completed'});
  const returning=f.runtime.startDesktop(next);await tick();
  assert.equal(f.native.messages.filter(m=>m.type==='start-desktop').length,1);
  browser.complete();await tick();
  assert.equal(f.runtime.child,f.native);
  assert.equal(f.native.messages.at(-1).input,next.requestId);
  f.native.emit('message',{state:'access_ready',runId,requestId:nativeRequest.requestId});
  f.native.emit('message',{state:'ready',runId,requestId:nativeRequest.requestId,target:{id:'stale-editor-session'}});
  assert.equal(f.runtime.state.state,'starting');
  f.native.emit('message',{state:'ready',runId:next.runId,requestId:next.requestId,target:{id:'new-editor-session',scope:'desktop'}});
  assert.equal((await returning).target.id,'new-editor-session');
  assert.equal(f.native.messages.filter(m=>m.type==='enable-desktop').length,1);
  assert.equal(f.state.children.length,2);
  assert.deepEqual(f.state.pairs.map(pair=>pair.input_id),['input-editor','input-source','input-read-back']);
});

test('Stop during native release cancels the queued browser without a late enrollment',async t=>{
  const f=await editor(t);f.state.tasks.set(runId,saved(browserRequest,'browser'));
  const opening=f.runtime.start(browserRequest),rejected=assert.rejects(opening,/computer_stopped/);
  await tick();await f.runtime.stop();
  f.native.emit('message',{state:'access_ready'});await rejected;
  assert.equal(f.runtime.ownsWorker,false);assert.equal(f.state.children.length,1);assert.equal(f.state.pairs.length,1);
});

test('scoped cancellation of a queued request cannot revoke the previous editor task',async t=>{
  const f=await editor(t);f.state.tasks.set(runId,saved(browserRequest,'browser'));
  const opening=f.runtime.start(browserRequest),rejected=assert.rejects(opening,/computer_stopped/);
  await tick();
  assert.equal((await f.runtime.stopAccess({requestId:browserRequest.requestId})).state,'stopped');
  await rejected;
  assert.equal(f.runtime.child,f.native);
  assert.equal(f.state.consents,0);
  assert.equal(f.native.messages.some(message=>message.type==='stop'),false);
});

test('local Stop, native emergency exit and changed principal revoke both owned workers',async t=>{
  for(const cause of ['stop','emergency','actor']){
    const f=await editor(t),browser=await openSource(f);
    if(cause==='emergency'){f.native.emit('exit',0);await f.runtime.stopping;}
    else if(cause==='actor'){f.state.actor='other';await f.runtime.desktopAccessStatus();}
    else await f.runtime.stop();
    assert.equal(browser.messages.filter(m=>m.type==='stop').length,1);
    assert.equal(f.native.messages.filter(m=>m.type==='stop').length,cause==='emergency'?0:1);
    f.native.emit('message',{state:'access_ready'});
    assert.equal(f.runtime.ownsWorker,false);assert.equal((await f.runtime.desktopAccessStatus()).enabled,false);
  }
});

test('an unacknowledged idle native Stop blocks replacement even after the browser exits',async t=>{
  const f=await editor(t);await openSource(f);
  f.native.postMessage=()=>{};f.native.kill=()=>false;
  f.runtime.stopGraceMs=5;
  assert.equal((await f.runtime.stop()).code,'stop_unconfirmed');
  f.native.emit('message',{state:'access_ready'});
  await assert.rejects(f.runtime.start(browserRequest),/session_active/);
  assert.equal((await f.runtime.desktopAccessStatus()).enabled,false);
  f.native.emit('exit',0);assert.equal(f.runtime.ownsWorker,false);
});
