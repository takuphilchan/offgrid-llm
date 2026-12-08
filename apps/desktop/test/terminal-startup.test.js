const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../terminal-renderer.js'),'utf8');
function renderer(createResult=()=>Promise.resolve(null)){
  let onEvent,resolveHandshake,rejectHandshake,frame=0;
  const nodes=new Map(),frames=new Map(),launches=[],hides=[];
  const document={activeElement:null,documentElement:{dataset:{},style:{setProperty(){},removeProperty(){}}},
    querySelectorAll:()=>[],getElementById(id){
      if(!nodes.has(id))nodes.set(id,{id,hidden:id==='find',addEventListener(){},hidePopover(){},focus(){document.activeElement=this;}});
      return nodes.get(id);
    }};
  const controls=()=>({isOpen:()=>false,localize(){}});
  const context=vm.createContext({document,window:{terminalDesktop:{onEvent:callback=>{onEvent=callback;},request:value=>{
    if(value.action==='handshake')return new Promise((resolve,reject)=>{resolveHandshake=resolve;rejectHandshake=reject;});
    if(value.action==='hide'){hides.push(value);return Promise.resolve();}
    if(value.action==='ack')return Promise.resolve();
    assert.equal(value.action,'create'); launches.push(value);return createResult();
  }}},
    localStorage:{getItem:()=>null,setItem(){}},terminalPreferences:{load:()=>({})},
    terminalTranslations:{configure(){},render(){},text:(_locale,key)=>key},Terminal:{strings:{}},
    mountTerminalPreferences:controls,mountTerminalSearch:controls,mountTerminalCommands:controls,
    matchMedia:()=>({matches:false,addEventListener(){}}),ResizeObserver:class{observe(){}},
    requestAnimationFrame:callback=>{frames.set(++frame,callback);return frame;},cancelAnimationFrame:id=>frames.delete(id)});
  vm.runInContext(source,context);
  return {document,event:onEvent,launches,hides,visible:()=>vm.runInContext('visible',context),
    showWaitingTab(){
      let line='';
      const term={rows:1,buffer:{active:{baseY:0,getLine:()=>({translateToString:()=>line})}},write(text,complete){line=text==='\x1b[2J'?'':text;complete();}};
      context.fixtureTab={id:'tab1',state:'running',cwd:'/demo',hasOutput:false,term};
      vm.runInContext('tabs.set(fixtureTab.id,fixtureTab);current=fixtureTab.id;updateIdentity(fixtureTab)',context);
    },
    async handshake(visible,available=true){resolveHandshake({generation:'test',available,presentation:{visible,locale:'en'}});await new Promise(setImmediate);},
    async failHandshake(){rejectHandshake(Error('terminal_untrusted_sender'));await new Promise(setImmediate);},
    flush(){for(const [id,callback] of frames){frames.delete(id);callback();}}};
}
test('a late hidden handshake cannot overwrite a newer terminal-open event',async()=>{
  const view=renderer();view.event({type:'visibility',visible:true});
  await view.handshake(false);view.flush();
  assert.equal(view.visible(),true);
  assert.equal(view.document.activeElement?.id,'terminal-welcome-title');
});
test('a late visible handshake cannot reopen a terminal the host has hidden',async()=>{
  const view=renderer();view.event({type:'visibility',visible:false});
  await view.handshake(true);view.flush();
  assert.equal(view.visible(),false);assert.equal(view.document.activeElement,null);
});
test('handshake initializes visibility when no newer host event has arrived',async()=>{
  const view=renderer();await view.handshake(true);view.flush();
  assert.equal(view.visible(),true);assert.equal(view.document.activeElement?.id,'terminal-welcome-title');
  view.event({type:'visibility',visible:false});assert.equal(view.visible(),false);
  view.event({type:'visibility',visible:true});assert.equal(view.visible(),true);
});
test('a late handshake preserves the host request to retain focus outside the terminal',async()=>{
  const view=renderer();view.event({type:'visibility',visible:true,focus:false});
  await view.handshake(false);view.flush();
  assert.equal(view.visible(),true);assert.equal(view.document.activeElement,null);
});
test('the first launch click survives startup once and uses the authenticated renderer generation',async()=>{
  for(const [button,kind] of [['start','cli'],['start-agent','agent'],['shell','shell']]){
    const view=renderer(),launch=view.document.getElementById(button);
    view.event({type:'visibility',visible:true});
    launch.onclick();launch.onclick();
    assert.equal(launch.disabled,true);
    assert.equal(view.launches.length,0);
    await view.handshake(false);
    assert.deepEqual(view.launches.map(request=>[request.kind,request.generation]),[[kind,'test']]);
    assert.equal(launch.disabled,false,'cancelling the folder picker permits an explicit retry');
  }
});
test('returning to Chat discards a pending launch even when the terminal reopens before startup finishes',async()=>{
  const view=renderer();
  view.event({type:'visibility',visible:true});
  view.document.getElementById('start').onclick();
  view.event({type:'visibility',visible:false});
  view.event({type:'visibility',visible:true});
  await view.handshake(true);
  assert.equal(view.launches.length,0);
});
test('Back to workspace accepts the first click during startup and cancels queued shell starts',async()=>{
  for(const [button,available] of [['chat',true],['hide',false]]){
    const view=renderer(),control=id=>view.document.getElementById(id);
    view.event({type:'visibility',visible:true});
    control('start').onclick();
    control(button).onclick();
    control(button).onclick();
    control('shell').onclick();
    assert.equal(view.hides.length,0);
    await view.handshake(true,available);
    assert.deepEqual(view.hides.map(request=>request.generation),['test']);
    assert.equal(view.launches.length,0);
  }
});
test('an early Back click cannot dismiss a view the host has since reopened',async()=>{
  const view=renderer();
  view.document.getElementById('chat').onclick();
  view.event({type:'visibility',visible:false});
  view.event({type:'visibility',visible:true});
  await view.handshake(true);
  assert.equal(view.hides.length,0);
  assert.equal(view.visible(),true);
});
test('unavailable or failed startup leaves launch controls disabled and explains why',async()=>{
  for(const failure of ['unavailable','rejected']){
    const view=renderer(),launch=view.document.getElementById('start');
    launch.onclick();
    if(failure==='unavailable')await view.handshake(true,false);else await view.failHandshake();
    assert.equal(view.launches.length,0);
    assert.equal(launch.disabled,true);
    assert.ok(view.document.getElementById('notice').textContent);
    if(failure==='rejected')assert.equal(view.document.getElementById('terminal-error-text').textContent,'terminal_untrusted_sender');
  }
});
test('starting a terminal shows progress immediately and restores the footer on folder cancellation or launch failure',async()=>{
  for(const failed of [false,true]){
    let resolveCreate,rejectCreate;
    const view=renderer(()=>new Promise((resolve,reject)=>{resolveCreate=resolve;rejectCreate=reject;}));
    const get=id=>view.document.getElementById(id);
    get('start').onclick();
    assert.equal(get('identity').textContent,'Starting terminal…');
    await view.handshake(true);
    assert.equal(get('identity').textContent,'Starting terminal…');
    if(failed)rejectCreate(Error('Terminal startup timed out.'));else resolveCreate(null);
    await new Promise(setImmediate);
    assert.equal(get('identity').textContent,'Local terminal · not sandboxed');
    assert.equal(get('start').disabled,false);
    assert.equal(get('terminal-error-details').hidden,!failed);
  }
});
test('a blank ConPTY frame retains startup feedback until text is painted, and worker failure clears it',async()=>{
  const view=renderer();await view.handshake(true);view.showWaitingTab();
  const identity=view.document.getElementById('identity');
  assert.equal(identity.textContent,'demo · Starting terminal…');
  const send=text=>view.event({type:'data',id:'tab1',sequence:1,text});
  send('\x1b[2J');
  assert.equal(identity.textContent,'demo · Starting terminal…');
  send('PS C:\\demo> ');
  assert.equal(identity.textContent,'demo · Session open');
  view.showWaitingTab();
  view.event({type:'error',id:'tab1',message:'Unable to start the shell.'});
  assert.equal(identity.textContent,'demo · uncertain');
  assert.equal(view.document.getElementById('terminal-error-text').textContent,'Unable to start the shell.');
});
